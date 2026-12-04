import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/current-org";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAtLeast18, isValidBirthDate } from "@/lib/auth/majority";
import { selectOrganizationAction } from "@/server/actions/organization";
import { PersonalSpaceNavigation } from "@/components/personal-space-navigation";
import personalSpaceStyles from "@/components/personal-space-navigation.module.css";

async function respondToInvitation(formData: FormData) {
  "use server";
  const organizationId = String(formData.get("organization_id") || "").trim();
  const response = String(formData.get("accept") || "");
  if (!organizationId || !["true", "false"].includes(response)) throw new Error("Invitation invalide.");
  const accept = response === "true";

  const { supabase, user } = await requireUser();
  if (accept) {
    const birthDate = String(formData.get("birth_date") || "");
    const majorityConfirmed = String(formData.get("majority_confirmed") || "") === "true";
    if (!isValidBirthDate(birthDate) || !isAtLeast18(birthDate) || !majorityConfirmed) {
      throw new Error("Pour accepter une invitation, tu dois avoir au moins 18 ans et confirmer ta majorité.");
    }
    const admin = createAdminClient();
    const { error: ageError } = await admin.rpc("register_magnisa_signup_age", {
      p_user: user.id, p_birth_date: birthDate, p_majority_confirmed: true,
    });
    if (ageError) throw new Error("Impossible d'enregistrer la vérification de majorité. L'invitation reste en attente.");
  }
  const { error } = await (supabase as any).rpc("respond_to_organization_invitation", {
    p_organization_id: organizationId,
    p_accept: accept,
  });
  if (error) throw new Error(error.message || "Impossible de répondre à l'invitation.");

  revalidatePath("/espace-personnel");
  revalidatePath("/choisir-organisation");
  // Accepter une invitation ajoute l'entreprise à la liste, sans l'ouvrir.
  if (accept) redirect("/espace-personnel");
}

export default async function PersonalSpace() {
  const { supabase, user } = await requireUser();

  const [{data:profile,error:profileError},{data:memberships,error:membershipsError},{data:invitations,error:invitationsError},{data:invitationHistory,error:invitationHistoryError}] = await Promise.all([
    supabase.from("profiles").select("full_name,username,public_id,email").eq("id",user.id).maybeSingle(),
    supabase.from("organization_members").select("organization_id,role,status,created_at").eq("user_id",user.id).eq("status","active").order("created_at",{ascending:true}),
    (supabase as any).rpc("get_my_organization_invitations"),
    (supabase as any).from("organization_invitation_history").select("id,organization_id,organization_name,role,status,invited_at,responded_at").eq("user_id",user.id).order("invited_at",{ascending:false}).limit(100),
  ]);
  if(profileError||membershipsError||invitationsError||invitationHistoryError)throw new Error("Espace personnel indisponible.");
  const pendingInvitations = invitations ?? [];
  const historyRows = invitationHistory ?? [];
  const ids=(memberships||[]).map(m=>m.organization_id);
  const organizationsResult = ids.length ? await supabase.from("organizations").select("id,name,currency").in("id",ids) : null;
  if(organizationsResult?.error)throw new Error("Impossible de charger les entreprises.");
  const companies: Array<{id:string;name:string;currency:string}> = organizationsResult?.data ?? [];
  const names=new Map(companies.map(company=>[company.id,company]));
  const {data:branding,error:brandingError} = ids.length
    ? await (supabase as any).from("company_settings_member_view")
        .select("organization_id,trade_name,logo_url,logo_storage_path").in("organization_id",ids)
    : {data:[],error:null};
  if(brandingError)throw new Error("Impossible de charger les identités visuelles des entreprises.");
  const brandingByOrg = new Map<string,{trade_name:string|null;logo_url:string|null;logo_storage_path:string|null}>();
  for(const item of branding ?? []) brandingByOrg.set(item.organization_id,item);
  const companyCards=await Promise.all((memberships||[]).map(async m=>{
    const company=names.get(m.organization_id);
    const visual=brandingByOrg.get(m.organization_id);
    let logoUrl=visual?.logo_url || null;
    if(visual?.logo_storage_path){
      const {data:signedLogo,error:signedLogoError}=await supabase.storage
        .from("organization-branding").createSignedUrl(visual.logo_storage_path,3600);
      if(!signedLogoError)logoUrl=signedLogo?.signedUrl || logoUrl;
    }
    if(logoUrl && !/^https:\/\//i.test(logoUrl))logoUrl=null;
    return {id:m.organization_id,name:company?.name||"Entreprise",tradeName:visual?.trade_name||null,logoUrl,currency:company?.currency||"MGA",role:m.role,created:m.role==="owner"};
  }));
  return <main className={`auth authPremium ${personalSpaceStyles.page}`} style={{maxWidth:1120,margin:"0 auto"}}>
    <p className="eyebrow">MAGNISA — Compte personnel</p>
    <h1>Mon espace MAGNISA</h1>
    <p className="muted">Ton point d’entrée personnel pour retrouver tes entreprises, tes invitations et tes finances personnelles.</p>
    <PersonalSpaceNavigation />
    <div className="card section" id="identite"><h2>Mon identité</h2>
      <p><strong>{profile?.full_name||"Profil à compléter"}</strong></p>
      <p>@{profile?.username||"à définir"} · {profile?.email||user.email||""}</p>
      <p className="muted">ID MAGNISA : {profile?.public_id||"Attribution en cours"}</p>
      <p className="muted">Ton compte personnel est indépendant des données de chaque entreprise.</p>
      <p><Link className="muted" href="#menu-compte-personnel">↑ Retour au menu du compte personnel</Link></p>
    </div>
    <section className="card section" id="mes-entreprises" aria-labelledby="personal-companies-title">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div><h2 id="personal-companies-title">Mes entreprises</h2><p className="muted">Entreprises auxquelles tu as accès.</p></div>
        <Link href="/creer-entreprise" className="button primary">+ Créer une entreprise</Link>
      </div>
      {!companyCards.length ? <div style={{padding:20,marginTop:12,border:"1px dashed var(--line)",borderRadius:12}}>
        <p><strong>Aucune entreprise pour le moment.</strong></p>
        <p className="muted">Tu peux créer ton premier espace professionnel ou consulter tes invitations.</p>
        <Link href="/espace-personnel#invitations" className="button">Consulter mes invitations</Link>
      </div> : <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12,marginTop:16}}>
        {companyCards.map(company=><article key={company.id} className="card" style={{padding:16,display:"grid",gap:10}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            {company.logoUrl ? <img src={company.logoUrl} alt={"Logo " + company.name} style={{width:44,height:44,borderRadius:12,objectFit:"contain",background:"var(--surface-muted, #eef2f8)",padding:4}}/> : <div aria-hidden="true" style={{width:44,height:44,borderRadius:12,display:"grid",placeItems:"center",fontWeight:700,background:"var(--surface-muted, #eef2f8)"}}>{company.name.slice(0,2).toUpperCase()}</div>}
            <div style={{minWidth:0}}><h3 style={{margin:0,overflowWrap:"anywhere"}}>{company.name}</h3>{company.tradeName && <small className="muted">{company.tradeName} · </small>}<small className="muted">{company.currency}</small></div>
          </div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <span className="badge">{company.created?"Créée par moi":"Entreprise rejointe"}</span>
            <span className="badge">Rôle : {company.role}</span>
          </div>
          <form action={selectOrganizationAction}>
            <input type="hidden" name="organization_id" value={company.id}/>
            <label>Mot de passe MAGNISA<input name="password" type="password" autoComplete="current-password" required/></label>
            <button className="button primary" type="submit" style={{width:"100%"}}>Ouvrir cette entreprise</button>
          </form>
        </article>)}
      </div>}
      <p><Link className="muted" href="#menu-compte-personnel">↑ Retour au menu du compte personnel</Link></p>
    </section>
    <section className="card section" id="invitations"><h2>Mes invitations</h2>
      {!pendingInvitations.length ? <p>Aucune invitation en attente.</p> :
        <ul>
          {pendingInvitations.map((invitation: {organization_id:string;organization_name:string;role:string;invited_at:string}) => (
            <li key={invitation.organization_id} style={{marginBottom:16}}>
              <p><strong>{invitation.organization_name}</strong></p>
              <p>Rôle proposé : {invitation.role}</p>
              <p className="muted">Invitation reçue le {new Date(invitation.invited_at).toLocaleDateString("fr-FR")}</p>
              <div className="actions">
                <form action={respondToInvitation} className="form" style={{maxWidth:360}}>
                  <input type="hidden" name="organization_id" value={invitation.organization_id}/>
                  <input type="hidden" name="accept" value="true"/>
                  <label htmlFor={"invitation-birth-" + invitation.organization_id}>Date de naissance (requise pour vérifier la majorité)</label>
                  <input id={"invitation-birth-" + invitation.organization_id} name="birth_date" type="date" required max={new Date().toISOString().slice(0,10)}/>
                  <label><input name="majority_confirmed" type="checkbox" value="true" required/> Je confirme avoir au moins 18 ans.</label>
                  <button className="button primary" type="submit">Accepter</button>
                </form>
                <form action={respondToInvitation}>
                  <input type="hidden" name="organization_id" value={invitation.organization_id}/>
                  <input type="hidden" name="accept" value="false"/>
                  <button className="button" type="submit">Refuser</button>
                </form>
              </div>
            </li>
          ))}
        </ul>}
      <p><Link className="muted" href="#menu-compte-personnel">↑ Retour au menu du compte personnel</Link></p>
    </section>
    <section className="card section" id="historique-invitations" aria-labelledby="invitation-history-title"><h2 id="invitation-history-title">Historique des invitations</h2>
      {!historyRows.length ? <p className="muted">Aucune invitation passée pour le moment.</p> : <div className="tableWrap"><table><thead><tr><th>Entreprise</th><th>Rôle</th><th>Statut</th><th>Reçue le</th><th>Réponse le</th></tr></thead><tbody>
        {historyRows.map((item:any)=><tr key={item.id}><td>{item.organization_name||"Entreprise"}</td><td>{item.role}</td><td>{item.status==="accepted"?"Acceptée":item.status==="declined"?"Refusée":item.status==="revoked"?"Retirée":"En attente"}</td><td>{new Date(item.invited_at).toLocaleDateString("fr-FR")}</td><td>{item.responded_at?new Date(item.responded_at).toLocaleDateString("fr-FR"):"—"}</td></tr>)}
      </tbody></table></div>}
      <p><Link className="muted" href="#menu-compte-personnel">↑ Retour au menu du compte personnel</Link></p>
    </section>
    <section className="card section"><h2>Mon budget personnel</h2>
      <p>Un espace financier personnel, distinct des budgets et de la comptabilité de tes entreprises.</p>
      <p className="muted">Revenus, dépenses, catégories, soldes, objectifs d’épargne et rapports mensuels.</p>
      <Link className="button primary" href="/budget-personnel">Ouvrir mon budget personnel</Link>
    </section>
    <section className="card section" id="parametres-personnels" aria-labelledby="personal-settings-title">
      <h2 id="personal-settings-title">Paramètres personnels</h2>
      <p>Les réglages de compte actuellement disponibles portent sur les informations du profil et la résidence. Ils sont conservés dans le module « Mon profil » de l’espace applicatif.</p>
      <p className="muted">Aucun réglage personnel de session ou de notification distinct n’est exposé dans cet espace à ce jour. Les paramètres propres à une entreprise restent accessibles selon les permissions de cette organisation.</p>
      <Link className="button" href="/choisir-organisation">Choisir une entreprise pour accéder à Mon profil</Link>
      <p><Link className="muted" href="#menu-compte-personnel">↑ Retour au menu du compte personnel</Link></p>
    </section>
  </main>;
}
