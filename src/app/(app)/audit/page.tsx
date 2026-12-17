import { formatDateTimeDisplay } from "@/lib/date-format";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";import { EmptyState } from "@/components/empty-state";
async function AuditWorkspace() {const ctx=await requireOrganization();await requirePermission(ctx,"audit.view");const {supabase,organizationId}=ctx;const {data=[]}=await supabase.from("audit_logs").select("*").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(200);const rows=data??[];return <><div className="pageHead"><div><h1>Journal d'activité</h1><p>Piste d'audit des opérations sensibles.</p></div></div>{!rows.length?<EmptyState title="Aucun événement" description="Le journal se remplit à mesure que des actions réelles sont réalisées."/>:<div className="tableWrap"><table><thead><tr><th>Date</th><th>Action</th><th>Entité</th><th>Utilisateur</th></tr></thead><tbody>{rows.map((x:any)=><tr key={x.id}><td>{formatDateTimeDisplay(x.created_at)}</td><td>{x.action}</td><td>{x.entity_type}</td><td>{x.actor_user_id||"Système"}</td></tr>)}</tbody></table></div>}</>}


export default function AuditPage(props: any) { return <ProgressiveModuleBoundary title="Audit" description="Chargement progressif de l’espace Audit."><AuditWorkspace {...props} /></ProgressiveModuleBoundary>; }
