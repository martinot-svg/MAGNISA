import { requireUser } from "@/lib/current-org";
import { PersonalSpaceNavigation } from "@/components/personal-space-navigation";
import styles from "@/components/personal-space-navigation.module.css";

export default async function PersonalSpace() {
  await requireUser();
  return (
    <main className={`auth authPremium ${styles.page}`} style={{ maxWidth: 1120, margin: "0 auto" }}>
      <p className="eyebrow">MAGNISA — Compte personnel</p>
      <h1>Mon espace MAGNISA</h1>
      <p className="muted">Ton point d’entrée personnel pour retrouver tes entreprises, tes invitations et tes finances personnelles.</p>
      <PersonalSpaceNavigation />
    </main>
  );
}
