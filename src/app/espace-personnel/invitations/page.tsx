import { requireUser } from "@/lib/current-org";
import { respondToOrganizationInvitation } from "@/server/actions/personal-space";
import { PersonalSpaceDetail } from "@/components/personal-space-detail";
import { PendingSubmitButton } from "@/components/pending-submit-button";

export default async function PersonalInvitationsPage() {
  const { supabase } = await requireUser();
  const { data: invitations, error } = await (supabase as any).rpc("get_my_organization_invitations");
  if (error) throw new Error("Impossible de charger tes invitations.");
  return <PersonalSpaceDetail title="Mes invitations" description="Invitations reçues et réponses en attente.">
    <section className="card section">
      {!invitations?.length ? <p>Aucune invitation en attente.</p> : <ul>
        {invitations.map((invitation: { organization_id: string; organization_name: string; role: string; invited_at: string }) =>
          <li key={invitation.organization_id} style={{ marginBottom: 16 }}>
            <p><strong>{invitation.organization_name}</strong></p><p>Rôle proposé : {invitation.role}</p>
            <p className="muted">Invitation reçue le {new Date(invitation.invited_at).toLocaleDateString("fr-FR")}</p>
            <div className="actions">
              <form action={respondToOrganizationInvitation} className="form" style={{ maxWidth: 360 }}>
                <input type="hidden" name="organization_id" value={invitation.organization_id} /><input type="hidden" name="accept" value="true" />
                <label htmlFor={"invitation-birth-" + invitation.organization_id}>Date de naissance (requise pour vérifier la majorité)</label>
                <input id={"invitation-birth-" + invitation.organization_id} name="birth_date" type="date" required max={new Date().toISOString().slice(0, 10)} />
                <label><input name="majority_confirmed" type="checkbox" value="true" required /> Je confirme avoir au moins 18 ans.</label>
                <PendingSubmitButton pendingLabel="Acceptation en cours…">Accepter</PendingSubmitButton>
              </form>
              <form action={respondToOrganizationInvitation}><input type="hidden" name="organization_id" value={invitation.organization_id} /><input type="hidden" name="accept" value="false" /><PendingSubmitButton className="button" pendingLabel="Refus en cours…">Refuser</PendingSubmitButton></form>
            </div>
          </li>)}
      </ul>}
    </section>
  </PersonalSpaceDetail>;
}
