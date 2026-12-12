import { notFound } from "next/navigation";
import { TreasuryNavigation } from "@/components/treasury-navigation";
import { TreasuryResponsiveCiControls } from "@/components/treasury-responsive-ci-controls";
import treasuryStyles from "../../(app)/tresorerie/treasury-responsive.module.css";

export default function TreasuryResponsiveCiPage() {
  if (process.env.TREASURY_CI_UI_FIXTURE !== "true") {
    notFound();
  }

  const panel = (title: string) => (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p>Données fictives de démonstration — aucune donnée financière réelle.</p>
    </section>
  );

  return (
    <main style={{ width: "100%", maxWidth: "1440px", margin: "0 auto", padding: "12px", minWidth: 0 }}>
      <h1>Audit responsive Trésorerie — fixture CI</h1>
      <TreasuryNavigation
        dashboard={<TreasuryResponsiveCiControls />}
        activities={<div className={treasuryStyles.activitySummary}><table className={treasuryStyles.activityTable}><thead><tr><th>Activité</th><th>Statut</th></tr></thead><tbody><tr><td>Opération fictive A</td><td>Simulée</td></tr><tr><td>Opération fictive B</td><td>Simulée</td></tr></tbody></table></div>}
        accounts={panel("Comptes")}
        receipts={panel("Encaissements")}
        disbursements={panel("Décaissements")}
        transfers={panel("Transferts")}
        reconciliation={panel("Rapprochements")}
        forecasts={panel("Prévisions")}
        cashJournal={panel("Journal")}
        reports={panel("Rapports")}
      />
    </main>
  );
}
