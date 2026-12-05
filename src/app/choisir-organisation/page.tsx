import { redirect } from "next/navigation";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { requireUser } from "@/lib/current-org";
import { selectOrganizationAction } from "@/server/actions/organization";
import { PendingSubmitButton } from "@/components/pending-submit-button";

export default async function SelectOrganizationPage() {
  const { supabase, user } = await requireUser();

  const { data: memberships, error } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  if (error) throw new Error("Impossible de charger tes organisations.");
  if (!memberships?.length) redirect("/espace-personnel");

  const { data: organizations, error: organizationsError } = await supabase
    .from("organizations")
    .select("id, name")
    .in(
      "id",
      memberships.map((membership) => membership.organization_id),
    );

  if (organizationsError) {
    throw new Error("Impossible de charger les informations des organisations.");
  }

  const names = new Map(
    (organizations ?? []).map((organization) => [
      organization.id,
      organization.name,
    ]),
  );

  return (
    <main className="auth authPremium">
      <BrandMark />
      <div>
        <p className="eyebrow">Espace sécurisé</p>
        <h1>Choisir une organisation</h1>
        <p className="muted">
          Ton compte dispose de plusieurs accès. Choisis explicitement l’entreprise sur laquelle tu souhaites travailler. Même si tu n’en as qu’une, tu gardes le contrôle de ton espace personnel.
        </p>
      </div>

      <Link href="/espace-personnel" className="button">Retour à mon espace personnel</Link>
      <Link href="/creer-entreprise" className="button">+ Créer une nouvelle entreprise</Link>
      {memberships.map((membership) => (
        <form
          action={selectOrganizationAction}
          className="form"
          key={membership.organization_id}
        >
          <input
            type="hidden"
            name="organization_id"
            value={membership.organization_id}
          />
          <label>Mot de passe MAGNISA<input name="password" type="password" autoComplete="current-password" required /></label>
          <PendingSubmitButton pendingLabel="Ouverture en cours…">
            {names.get(membership.organization_id) || "Organisation"}
          </PendingSubmitButton>
        </form>
      ))}
    </main>
  );
}
