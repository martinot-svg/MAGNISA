import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, ExpenseComposerPanel, ExpenseHistoryPanel } from "@/components/critical-progressive-panels";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";

async function ExpensesWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "treasury.view");
  return (
    <>
      <div className="pageHead">
        <div><h1>Charges & dépenses</h1><p>La nature économique et le compte PCG sont déterminés avant la génération automatique de l’écriture.</p></div>
        <div className="actions"><Suspense fallback={<span className="button" aria-disabled="true">Préparation du formulaire…</span>}><ExpenseComposerPanel ctx={ctx} /></Suspense></div>
      </div>
      <div className="twoCols">
        <section><Suspense fallback={<CriticalPanelSkeleton title="Historique des dépenses" />}><ExpenseHistoryPanel ctx={ctx} /></Suspense></section>
        <section><div className="card"><p className="muted">Le formulaire de saisie reste disponible depuis le bouton en haut à droite. La liste des opérations reste visible pendant la saisie.</p></div></section>
      </div>
    </>
  );
}

export default function ExpensesPage(props: any) {
  return <ProgressiveModuleBoundary title="Dépenses" description="Suivi des dépenses et justificatifs."><ExpensesWorkspace {...props} /></ProgressiveModuleBoundary>;
}
