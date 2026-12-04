import { requireUser } from "@/lib/current-org";
import { PersonalSpaceDetail } from "@/components/personal-space-detail";

export default async function InvitationHistoryPage() {
  const { supabase, user } = await requireUser();
  const { data: rows, error } = await (supabase as any).from("organization_invitation_history")
    .select("id,organization_id,organization_name,role,status,invited_at,responded_at")
    .eq("user_id", user.id).order("invited_at", { ascending: false }).limit(100);
  if (error) throw new Error("Impossible de charger l'historique des invitations.");
  return <PersonalSpaceDetail title="Historique des invitations" description="Consultation des invitations précédentes, de leurs dates et de leurs statuts.">
    <section className="card section">
      {!rows?.length ? <p className="muted">Aucune invitation passée pour le moment.</p> :
        <div className="tableWrap"><table><thead><tr><th>Entreprise</th><th>Rôle</th><th>Statut</th><th>Reçue le</th><th>Réponse le</th></tr></thead><tbody>
          {rows.map((item: any) => <tr key={item.id}><td>{item.organization_name || "Entreprise"}</td><td>{item.role}</td>
            <td>{item.status === "accepted" ? "Acceptée" : item.status === "declined" ? "Refusée" : item.status === "revoked" ? "Retirée" : "En attente"}</td>
            <td>{new Date(item.invited_at).toLocaleDateString("fr-FR")}</td><td>{item.responded_at ? new Date(item.responded_at).toLocaleDateString("fr-FR") : "—"}</td></tr>)}
        </tbody></table></div>}
    </section>
  </PersonalSpaceDetail>;
}
