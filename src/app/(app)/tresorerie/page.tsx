import { FormDialog } from "@/components/form-dialog";
import { randomUUID } from "node:crypto";
import { recordInternalTransferDebit, confirmInternalTransferCredit } from "@/server/actions/core";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import {assertPermission, requirePermission } from "@/lib/permissions";
import { EmptyState } from "@/components/empty-state";
import { money } from "@/lib/money";
import { TreasuryAccountDialog } from "@/components/treasury-account-dialog";
import { TreasuryNavigation } from "@/components/treasury-navigation";
import { TreasuryDashboardChart } from "@/components/treasury-dashboard-chart";
import { InternalTransferForm } from "@/components/internal-transfer-form";

async function createAccount(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.transfer");

  const type=String(fd.get("type")||"");
  if(!["bank","cash","mobile_money","cheque_clearing"].includes(type)) throw new Error("Type de compte invalide.");
  const field=(key:string)=>String(fd.get(key)||"").trim();
  const currency=field("currency");
  if(!["MGA","EUR","USD"].includes(currency)) throw new Error("Devise invalide.");
  let name=field("name");
  const details:Record<string,string>={currency};
  if(type==="mobile_money"){
    const service=field("service");
    if(!["MVola","Orange Money","Airtel Money"].includes(service)) throw new Error("Service Mobile Money invalide.");
    const operator=service==="MVola"?"Yas":service==="Orange Money"?"Orange":"Airtel";
    const phone=field("phone").replace(/[ .-]/g,"");
    if(!/^\+261\d{9}$/.test(phone)) throw new Error("Numéro Mobile Money invalide (format +261XXXXXXXXX).");
    const accountType=field("account_category");
    if(!["personal","business","merchant"].includes(accountType)) throw new Error("Type de compte Mobile Money invalide.");
    name=service;
    Object.assign(details,{service,operator,phone,account_type:accountType});
  }else if(type==="bank"){
    const institutionId=field("institution_id");
    const manual=institutionId==="manual";
    let institutionName=manual?field("other_bank"):"";
    let institutionCategory="other";
    let institutionLocation: {id:string;branch_name:string;city:string;region:string|null;address:string|null}|null=null;
    if(institutionId&&!manual){
      const {data:institution,error:institutionError}=await ctx.supabase.from("financial_institutions")
        .select("id,display_name,category").eq("id",institutionId).eq("country_code","MG").eq("is_active",true)
        .or(`organization_id.is.null,organization_id.eq.${ctx.organizationId}`).maybeSingle();
      if(institutionError||!institution)throw new Error("Établissement financier invalide ou indisponible.");
      if(!["bank","microfinance"].includes(institution.category))throw new Error("Catégorie d'établissement non autorisée pour ce compte.");
      institutionName=institution.display_name;
      institutionCategory=institution.category;
      const locationId=field("location_id");
      if(locationId){
        const {data:location,error:locationError}=await ctx.supabase.from("financial_institution_locations")
          .select("id,branch_name,city,region,address").eq("id",locationId).eq("institution_id",institution.id).eq("is_active",true)
          .or(`organization_id.is.null,organization_id.eq.${ctx.organizationId}`).maybeSingle();
        if(locationError||!location)throw new Error("Agence ou point de service invalide pour cet établissement.");
        institutionLocation=location;
      }
    }
    const bank=institutionName.trim();
    const bankType=field("bank_type"),holder=field("holder"),accountNumber=field("account_number");
    if(!bank||!holder||!accountNumber||!["current","savings","term","other"].includes(bankType)) throw new Error("Informations bancaires incomplètes.");
    if(!manual&&!institutionId)throw new Error("Sélectionne une banque ou une institution de microfinance.");
    name=bank;
    Object.assign(details,{bank,institution_id:manual?"":institutionId,institution_category:institutionCategory,institution_name:bank,location_id:institutionLocation?.id??"",location_label:institutionLocation?[institutionLocation.branch_name,institutionLocation.city,institutionLocation.region,institutionLocation.address].filter(Boolean).join(" · "):"",bank_type:bankType,holder,account_number:accountNumber,branch:institutionLocation?.branch_name||field("branch"),address:field("bank_address"),rib:field("rib"),description:field("description")});
  }else if(type==="cash"){
    if(!name||!field("responsible")||!["main","secondary","petty","sales","other"].includes(field("cash_type"))) throw new Error("Informations de caisse incomplètes.");
    Object.assign(details,{cash_type:field("cash_type"),responsible:field("responsible"),location:field("location"),description:field("description")});
  }else{
    if(!name||!["clients","other","all"].includes(field("cheque_category"))) throw new Error("Informations de chèques incomplètes.");
    Object.assign(details,{category:field("cheque_category"),responsible:field("responsible"),description:field("description")});
  }
  const {error}=await ctx.supabase.rpc("create_financial_account_detailed",{p_org:ctx.organizationId,p_type:type,p_name:name,p_details:details});
  if(error) throw new Error(error.message);
  revalidatePath("/tresorerie");
  revalidatePath("/dashboard");
}

export default async function Treasury(){const ctx=await requireOrganization();await requirePermission(ctx,"treasury.view");const {supabase,organizationId}=ctx;
  const [{ data: accountsData, error: accountsError }, { data: org }, {data:transactionsData, error:transactionsError},{data:reconciliationsData, error:reconciliationsError},{data:internalTransfersData, error:internalTransfersError},{data:institutionsData,error:institutionsError},{data:locationsData,error:locationsError}] = await Promise.all([
    supabase
      .from("financial_accounts")
      .select("id,name,type,balance,is_active,mvola_account_category,details,magnisa_reference")
      .eq("organization_id", organizationId)
      .order("name"),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("financial_transactions").select("id,magnisa_reference,financial_account_id,transaction_date,amount,kind,description,reference").eq("organization_id",organizationId).order("transaction_date",{ascending:false}).limit(100),
    supabase.from("magnisa_account_reconciliation").select("financial_account_id,name,balance,movements_sum,balance_difference,reconciliation_status").eq("organization_id",organizationId),
    supabase.from("magnisa_internal_transfers").select("id,magnisa_reference,source_account_id,destination_account_id,transfer_date,received_date,source_debit,destination_credit,operator_fee,source_reference,destination_reference,status").eq("organization_id",organizationId).order("transfer_date",{ascending:false}).limit(100),
    supabase.from("financial_institutions").select("id,display_name,category,verification_status").eq("country_code","MG").eq("is_active",true).or(`organization_id.is.null,organization_id.eq.${organizationId}`).order("display_name"),
    supabase.from("financial_institution_locations").select("id,institution_id,branch_name,city,region,address,verification_status").eq("is_active",true).or(`organization_id.is.null,organization_id.eq.${organizationId}`).order("city").order("branch_name"),
  ]);
  // PostgREST returns data:null on a query error; a default value in destructuring
  // only handles undefined. Never crash the whole treasury page on an unavailable
  // optional transfer/reconciliation view, nor pretend the data were genuinely empty.
  const accounts=accountsData??[];
  const transactions=transactionsData??[];
  const reconciliations=reconciliationsData??[];
  const internalTransfers=internalTransfersData??[];
  if(accountsError||transactionsError) {
    console.error("[tresorerie] Required query failed", accountsError?.code, transactionsError?.code);
    throw new Error("Les comptes ou mouvements de trésorerie ne peuvent pas être chargés.");
  }
  if(reconciliationsError) console.error("[tresorerie] Reconciliation query failed", reconciliationsError.code, reconciliationsError.message);
  if(institutionsError) console.error("[tresorerie] Institution catalog query failed", institutionsError.code, institutionsError.message);
  if(locationsError) console.error("[tresorerie] Institution location catalog query failed", locationsError.code, locationsError.message);
  if(internalTransfersError) console.error("[tresorerie] Transfer query failed", internalTransfersError.code, internalTransfersError.message);

  const organizationCurrency = org?.currency || "MGA";
  const comparableTransactions = transactions.filter((t:any) => {
    const account = accounts.find((a:any) => a.id === t.financial_account_id);
    return String(account?.details?.currency || organizationCurrency) === organizationCurrency;
  });

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Trésorerie</h1>
          <p>Banque, caisse, Mobile Money, chèques et transferts internes.</p>
        </div>
        <TreasuryAccountDialog createAccount={createAccount} institutions={institutionsData??[]} locations={locationsData??[]} />
      </div>

      <TreasuryNavigation
        dashboard={<section className="section">
          <h2>Tableau de bord de trésorerie</h2>
          <TreasuryDashboardChart active={accounts.filter((a:any)=>a.is_active).length} total={accounts.length} inflows={comparableTransactions.reduce((sum:any,t:any)=>sum+Math.max(0,Number(t.amount)||0),0)} outflows={comparableTransactions.reduce((sum:any,t:any)=>sum+Math.max(0,-(Number(t.amount)||0)),0)} currency={organizationCurrency}/>
          <p className="muted">Les soldes de comptes sont consultables dans Comptes. Les montants en devises différentes ne sont pas additionnés.</p>
          <h3>Activité récente</h3>
          {!transactions.length?<EmptyState title="Aucun mouvement" description="Les opérations réelles enregistrées apparaîtront ici."/>:
          <div className="card">{transactions.slice(0,5).map((t:any)=><p key={t.id}><strong>{t.transaction_date}</strong> · {t.description||t.reference||t.kind} · {money(t.amount,org?.currency||"MGA")}</p>)}</div>}
        </section>}
        accounts={<section className="section">
          <h2>Comptes de trésorerie</h2>
          {!accounts.length?<EmptyState title="Aucun compte financier" description="Clique sur Nouveau compte en haut à droite pour créer ton premier compte."/>:
          <div className="grid2">{accounts.map((a:any)=><div className="card" key={a.id}>
            <div className="muted">{a.type==="bank"?"Banque":a.type==="cash"?"Caisse":a.type==="mobile_money"?"Mobile Money":"Chèques à encaisser"}</div>
            <h3>{a.name}</h3><p className="muted"><code>{a.magnisa_reference || "-"}</code></p><div className="metric">{money(a.balance,org?.currency||"MGA")}</div>
            {!a.is_active&&<p className="muted">Compte inactif</p>}
            <Link className="button" href={`/tresorerie/comptes/${a.id}`}>Voir les mouvements</Link>
          </div>)}</div>}
        </section>}
        movements={<section className="section"><h2>Mouvements de trésorerie</h2>
          {!transactions.length?<EmptyState title="Aucun mouvement" description="Les entrées, sorties et transferts validés apparaîtront ici."/>:
          <div className="card" style={{overflowX:"auto"}}><table style={{width:"100%"}}><thead><tr><th>Date</th><th>Réf. MAGNISA</th><th>Compte</th><th>Opération</th><th>Référence source</th><th>Montant</th></tr></thead><tbody>
            {transactions.map((t:any)=><tr key={t.id}><td>{t.transaction_date}</td><td><code>{t.magnisa_reference||"-"}</code></td><td>{accounts.find((a:any)=>a.id===t.financial_account_id)?.name||"Compte indisponible"}</td><td>{t.description||t.kind}</td><td>{t.reference||"-"}</td><td>{money(t.amount,org?.currency||"MGA")}</td></tr>)}
          </tbody></table></div>}
        </section>}
        transfers={<section className="section">
          <h2>Transferts internes - opérations réelles</h2>
          <p className="muted">Enregistre uniquement un débit déjà constaté sur le compte source. Le destinataire n'est crédité dans MAGNISA qu'après confirmation de son crédit réel.</p>
          <div>
            {internalTransfersError
              ? <p role="alert" className="error">Le suivi des transferts internes est temporairement indisponible. Aucun nouveau virement ne peut être confirmé depuis cet écran tant que les données ne sont pas accessibles.</p>
              : <FormDialog title="Enregistrer un virement interne" buttonLabel="+ Enregistrer un virement"><InternalTransferForm action={recordInternalTransferDebit} accounts={accounts.filter((a:any)=>a.is_active)} requestKey={randomUUID()}/></FormDialog>}

          </div>
          <h3>Suivi et confirmation des crédits</h3>
          {internalTransfersError
            ? <p className="muted" role="status">Le registre des transferts ne peut pas être consulté pour le moment.</p>
            : !internalTransfers.length?<EmptyState title="Aucun transfert suivi" description="Le premier transfert réel enregistré apparaîtra ici."/>:
          <div className="card" style={{overflowX:"auto"}}><table style={{width:"100%"}}><thead><tr><th>Date / référence</th><th>Trajet</th><th>Débit source</th><th>Frais</th><th>Crédit attendu</th><th>État / confirmation</th></tr></thead><tbody>
          {internalTransfers.map((t:any)=><tr key={t.id}>
            <td>{t.transfer_date}<div><code>{t.magnisa_reference||"-"}</code></div><div className="muted">Source : {t.source_reference}</div></td>
            <td>{accounts.find((a:any)=>a.id===t.source_account_id)?.name||"Source"} → {accounts.find((a:any)=>a.id===t.destination_account_id)?.name||"Destination"}</td>
            <td>{money(t.source_debit,org?.currency||"MGA")}</td><td>{money(t.operator_fee,org?.currency||"MGA")}</td><td>{money(t.destination_credit,org?.currency||"MGA")}</td>
            <td>{t.status==="completed"?<><strong>Crédit confirmé</strong><div className="muted">{t.received_date} · {t.destination_reference}</div></>:
              <FormDialog title="Confirmer la réception du virement interne" buttonLabel="Confirmer le crédit reçu"><form action={confirmInternalTransferCredit} className="form">
                <strong>En transit</strong><input type="hidden" name="transfer_id" value={t.id}/>
                <label>Date de réception<input type="date" name="date" min={t.transfer_date} required/></label>
                <label>Référence du crédit<input name="reference" required minLength={2} placeholder="Relevé destinataire"/></label>
                <button className="button" type="submit">Confirmer le crédit reçu</button>
              </form></FormDialog>}
            </td></tr>)}
          </tbody></table></div>}
          <h3>Historique des transferts antérieurs</h3>
          <p className="muted">Les anciens transferts déjà comptabilisés restent visibles dans Mouvements. Ils ne sont pas recréés dans le nouveau suivi.</p>
        </section>}
        reconciliation={<section className="section"><h2>Rapprochement des comptes</h2>
          <p className="muted">Contrôle de cohérence entre les soldes MAGNISA et les mouvements enregistrés. Ce contrôle ne constitue pas un rapprochement avec un relevé bancaire externe.</p>
          {reconciliationsError
            ? <p className="error" role="alert">Les données de rapprochement sont actuellement indisponibles.</p>
            : !reconciliations.length?<EmptyState title="Aucun rapprochement disponible" description="Aucune donnée de contrôle à afficher."/>:
          <div className="card" style={{overflowX:"auto"}}><table style={{width:"100%"}}><thead><tr><th>Compte</th><th>Solde</th><th>Somme des mouvements</th><th>Écart</th><th>État</th></tr></thead><tbody>
          {reconciliations.map((a:any)=><tr key={a.financial_account_id}><td>{a.name}</td><td>{money(a.balance,org?.currency||"MGA")}</td><td>{money(a.movements_sum,org?.currency||"MGA")}</td><td>{money(a.balance_difference,org?.currency||"MGA")}</td><td>{a.reconciliation_status||"À contrôler"}</td></tr>)}
          </tbody></table></div>}
        </section>}
      />
    </>
  );
}
