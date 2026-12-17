import { requirePermission } from "@/lib/permissions";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { isAllowedSignupEmail } from "@/lib/auth/domain";
import { FormDialog } from "@/components/form-dialog";
import { NexusBadge, NEXUS_LEVELS, TECHNICAL_ROLE_LABELS } from "@/lib/nexus";
import { updateNexusJobTitle, setNexusUserPermission, setNexusRolePermission } from "@/server/actions/nexus";

const PERMISSIONS = [
  "customers.create","services.create","quotes.create","quotes.edit","quotes.accept",
  "orders.manage","invoices.create","invoices.issue","invoices.cancel","payments.record",
  "expenses.record","treasury.transfer","suppliers.manage","inventory.view","inventory.manage",
  "payroll.manage","payroll.pay","accounting.manage","reports.export","settings.manage",
  "users.manage","audit.view","treasury.view","finance.view","accounting.view","payroll.view",
  "suppliers.view","reports.view","sales.view","billing.view","prospects.convert",
  "commissions.contribute","commissions.view_own","commissions.view_team","commissions.policy.manage",
  "commissions.calculate","commissions.approve","commissions.pay","commissions.audit","email.send",
] as const;
const EDITABLE_ROLES = [
  "admin","director","finance_manager","accountant","sales","cashier","hr","auditor","employee","viewer",
] as const;

async function invite(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  if (!["owner", "admin"].includes(ctx.role)) throw new Error("Permission insuffisante");
  const email = String(fd.get("email") || "").trim().toLowerCase();
  const role = String(fd.get("role") || "viewer");
  if (!isAllowedSignupEmail(email)) throw new Error("Adresse e-mail invalide ou temporaire.");
  const { data, error } = await ctx.supabase.functions.invoke("invite-user", {
    body: { organizationId: ctx.organizationId, email, role },
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(String(data.error));
  revalidatePath("/utilisateurs");
}

async function UsersWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "users.manage");
  const [
    { data: membersData, error },
    { data: memberDetailsData, error: detailError },
    { data: userOverridesData, error: overrideError },
    { data: roleOverridesData, error: roleError },
  ] = await Promise.all([
    ctx.supabase.rpc("organization_member_directory", { p_org: ctx.organizationId }),
    ctx.supabase.from("organization_members").select("user_id,job_title")
      .eq("organization_id", ctx.organizationId),
    ctx.supabase.from("nexus_user_permissions").select("user_id,permission_key,allowed")
      .eq("organization_id", ctx.organizationId),
    ctx.supabase.from("role_permissions").select("role,permission_key,allowed")
      .eq("organization_id", ctx.organizationId),
  ]);
  if (error) throw new Error(error.message);
  if (detailError) throw new Error("Impossible de charger les fonctions des membres.");
  if (overrideError) throw new Error("Impossible de charger les permissions NEXUS.");
  if (roleError) throw new Error("Impossible de charger les profils de permissions.");
  const members = membersData ?? [];
  const memberDetails = memberDetailsData ?? [];
  const userOverrides = userOverridesData ?? [];
  const roleOverrides = roleOverridesData ?? [];
  const details = new Map(memberDetails.map((item: any) => [item.user_id, item.job_title]));
  const overridesByUser = new Map<string, Array<{permission_key:string;allowed:boolean}>>();
  for (const row of userOverrides as Array<{user_id:string;permission_key:string;allowed:boolean}>) {
    const list = overridesByUser.get(row.user_id) || [];
    list.push({permission_key:row.permission_key,allowed:row.allowed});
    overridesByUser.set(row.user_id,list);
  }

  return (
    <>
      <div className="pageHead">
        <div>
          <p className="eyebrow">NEXUS · Gouvernance des accès</p>
          <h1>Utilisateurs & accès</h1>
          <p>Les niveaux classent les responsabilités ; les permissions effectives restent configurables indépendamment.</p>
        </div>
        <div className="actions">
          {["owner", "admin"].includes(ctx.role) && (
            <FormDialog title="Inviter un utilisateur" buttonLabel="+ Inviter un utilisateur">
              <form action={invite} className="form">
                <div className="field">
                  <label>Adresse e-mail</label>
                  <input type="email" name="email" required />
                </div>
                <div className="field">
                  <label>Rôle technique</label>
                  <select name="role" defaultValue="employee">
                    <option value="admin">Administrateur</option>
                    <option value="director">Direction</option>
                    <option value="finance_manager">Responsable financier</option>
                    <option value="accountant">Comptable</option>
                    <option value="sales">Commercial</option>
                    <option value="cashier">Caissier</option>
                    <option value="hr">Ressources humaines</option>
                    <option value="auditor">Auditeur</option>
                    <option value="employee">Employé</option>
                    <option value="viewer">Consultation seule</option>
                  </select>
                </div>
                <button className="button primary">Envoyer l'invitation</button>
              </form>
            </FormDialog>
          )}
        </div>
      </div>

      <section className="section">
        <h2>Niveaux hiérarchiques NEXUS</h2>
        <div style={{display:"flex",flexWrap:"wrap",gap:18,alignItems:"center"}}>
          {(Object.keys(NEXUS_LEVELS) as Array<keyof typeof NEXUS_LEVELS>).map((level) => (
            <div key={level} style={{display:"flex",alignItems:"center",gap:8}}>
              <NexusBadge role={NEXUS_LEVELS[level].roles[0]} size={36}/>
              <span style={{fontSize:12,fontWeight:700}}>{level}</span>
            </div>
          ))}
        </div>
        <p className="muted">Le badge NEXUS est une classification visuelle. Il n'accorde aucun droit à lui seul.</p>
      </section>

      <section className="section">
        <h2>Personnalisation des profils de rôle</h2>
        <p className="muted">Les permissions configurées ici s'appliquent au rôle technique choisi. Les exceptions individuelles ci-dessous restent prioritaires.</p>
        <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>
          {(roleOverrides as Array<{role:string;permission_key:string;allowed:boolean}>).map((item) => (
            <span className="badge" key={item.role + item.permission_key}>
              {TECHNICAL_ROLE_LABELS[item.role] || item.role} · {item.allowed ? "Autorisé" : "Refusé"} · {item.permission_key}
            </span>
          ))}
          {!roleOverrides.length && <small className="muted">Aucune surcharge : les droits par défaut du moteur sont appliqués.</small>}
        </div>
        {["owner", "admin"].includes(ctx.role) && (
          <FormDialog title="Configurer les permissions d'un rôle" buttonLabel="Configurer un rôle">
            <form action={setNexusRolePermission} className="form">
              <div className="field">
                <label>Rôle technique</label>
                <select name="role" defaultValue="employee">
                  {EDITABLE_ROLES.map((role) => <option key={role} value={role}>{TECHNICAL_ROLE_LABELS[role]}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Permission</label>
                <select name="permission" defaultValue="reports.view">
                  {PERMISSIONS.map((permission) => <option key={permission} value={permission}>{permission}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Décision</label>
                <select name="decision" defaultValue="inherit">
                  <option value="inherit">Valeur par défaut du moteur</option>
                  <option value="allow">Autoriser (dans la limite de mon autorité)</option>
                  <option value="deny">Refuser</option>
                </select>
              </div>
              <button className="button primary">Enregistrer le profil</button>
            </form>
          </FormDialog>
        )}
      </section>

      <section className="section">
        <h2>Membres de l'organisation</h2>
        <div className="tableWrap">
          <table>
            <thead>
              <tr><th>Utilisateur</th><th>Niveau / rôle</th><th>Fonction personnalisée</th><th>Permissions individuelles</th></tr>
            </thead>
            <tbody>
              {members.map((m: any) => {
                const overrides = overridesByUser.get(m.user_id) || [];
                const jobTitle = String(details.get(m.user_id) || "");
                return (
                  <tr key={m.user_id}>
                    <td>
                      <div>{m.email || m.user_id}</div>
                      <small className="muted">{m.status}</small>
                    </td>
                    <td>
                      <div style={{display:"flex",alignItems:"center",gap:8}}>
                        <NexusBadge role={m.role} size={34}/>
                        <div>
                          <strong style={{display:"block",fontSize:12}}>{TECHNICAL_ROLE_LABELS[m.role] || m.role}</strong>
                          <small className="muted">{m.role}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      {m.status === "active" ? (
                        <FormDialog title="Modifier la fonction" buttonLabel="Modifier la fonction">
                          <form action={updateNexusJobTitle} className="form">
                            <input type="hidden" name="userId" value={m.user_id}/>
                            <div className="field">
                              <label>Fonction professionnelle</label>
                              <input name="jobTitle" defaultValue={jobTitle} placeholder="Ex. Business Developer" maxLength={100}/>
                            </div>
                            <button className="button primary">Enregistrer</button>
                          </form>
                        </FormDialog>
                      ) : <span className="muted">Disponible après activation</span>}
                    </td>
                    <td>
                      {m.status === "active" ? (
                        <div style={{display:"grid",gap:8,minWidth:230}}>
                          <div style={{display:"flex",flexWrap:"wrap",gap:5}}>
                            {overrides.map((item) => (
                              <span key={item.permission_key} className="badge">
                                {item.allowed ? "Autorisé" : "Refusé"} · {item.permission_key}
                              </span>
                            ))}
                            {!overrides.length && <small className="muted">Héritage du rôle</small>}
                          </div>
                          <FormDialog title="Personnaliser une permission" buttonLabel="Personnaliser">
                            <form action={setNexusUserPermission} className="form">
                              <input type="hidden" name="userId" value={m.user_id}/>
                              <div className="field">
                                <label>Permission</label>
                                <select name="permission" defaultValue="reports.view">
                                  {PERMISSIONS.map((permission) => <option key={permission} value={permission}>{permission}</option>)}
                                </select>
                              </div>
                              <div className="field">
                                <label>Décision individuelle</label>
                                <select name="decision" defaultValue="inherit">
                                  <option value="inherit">Hériter du rôle</option>
                                  <option value="allow">Autoriser (si mon autorité le permet)</option>
                                  <option value="deny">Refuser</option>
                                </select>
                              </div>
                              <button className="button primary">Enregistrer la permission</button>
                            </form>
                          </FormDialog>
                        </div>
                      ) : <span className="muted">Aucune modification avant activation</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}


export default function UsersPage(props: any) { return <ProgressiveModuleBoundary title="Utilisateurs" description="Chargement progressif de l’espace Utilisateurs."><UsersWorkspace {...props} /></ProgressiveModuleBoundary>; }
