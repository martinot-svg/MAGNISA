import Link from "next/link";
import { requireUser } from "@/lib/current-org";
import { PersonalSpaceDetail } from "@/components/personal-space-detail";

export default async function PersonalSettingsPage() {
  await requireUser();
  return <PersonalSpaceDetail title="Paramètres personnels" description="Accès aux réglages personnels actuellement disponibles.">
    <section className="card section">
      <h2>Profil et informations du compte</h2>
      <p>Les réglages de compte actuellement disponibles portent sur les informations du profil et la résidence. Ils sont conservés dans le module « Mon profil » de l’espace applicatif.</p>
      <p className="muted">Aucun réglage personnel de session ou de notification distinct n’est exposé dans cet espace à ce jour. Les paramètres propres à une entreprise restent accessibles selon les permissions de cette organisation.</p>
      <Link className="button primary" href="/choisir-organisation">Choisir une entreprise pour accéder à Mon profil</Link>
    </section>
  </PersonalSpaceDetail>;
}
