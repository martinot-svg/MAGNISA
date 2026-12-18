import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, PaymentComposerPanel, PaymentHistoryPanel } from "@/components/critical-progressive-panels";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";

async function PaymentsWorkspace({ searchParams }: { searchParams: Promise<{ enregistrement?: string }> }) {
  const { enregistrement } = await searchParams;
  const ctx = await requireOrganization();
  await requirePermission(ctx, "treasury.view");
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Paiements</h1>
          <p>Un paiement confirmé réduit la créance et augmente le compte financier choisi.</p>
        </div>
        <div className="actions">
          <Suspense fallback={<span className="button" aria-disabled="true">Préparation du formulaire…</span>}>
            <PaymentComposerPanel ctx={ctx} />
          </Suspense>
        </div>
      </div>
      {enregistrement === "succes" && <div className="card" role="status"><strong>Paiement enregistré avec succès.</strong> Le formulaire a été réinitialisé pour un nouveau paiement.</div>}
      <Suspense fallback={<CriticalPanelSkeleton title="Historique des paiements" />}>
        <PaymentHistoryPanel ctx={ctx} />
      </Suspense>
    </>
  );
}

export default function PaymentsPage(props: any) {
  return <ProgressiveModuleBoundary title="Paiements" description="Encaissements, règlements et historique."><PaymentsWorkspace {...props} /></ProgressiveModuleBoundary>;
}
