import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, ProcurementComposerPanel, ProcurementOrdersPanel } from "@/components/critical-progressive-panels";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission, hasPermission } from "@/lib/permissions";\nimport { canDocumentAction } from "@/lib/document-permissions";

async function ApprovisionnementsWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "inventory.view");
  const canManage = await hasPermission(ctx, "inventory.manage");\n  const [canExportDocument, canPrintDocument] = await Promise.all([\n    canDocumentAction(ctx, "documents.export", "purchase_order"),\n    canDocumentAction(ctx, "documents.print", "purchase_order"),\n  ]);
  return (
    <>
      <div className="pageHead">
        <div><h1>Approvisionnements</h1><p>Commandes fournisseurs, réceptions partielles et entrées de stock validées.</p></div>
        {canManage && <div className="actions"><Suspense fallback={<span className="button" aria-disabled="true">Préparation de la commande…</span>}><ProcurementComposerPanel ctx={ctx} /></Suspense></div>}
      </div>
      <Suspense fallback={<CriticalPanelSkeleton title="Commandes fournisseurs et réceptions" />}>
        <ProcurementOrdersPanel ctx={ctx} canManage={canManage} canExportDocument={canExportDocument} canPrintDocument={canPrintDocument} />
      </Suspense>
      <p className="muted">Une réception validée crée un mouvement de stock uniquement pour les biens appartenant à l'entreprise et suivis en quantité. Elle ne crée aucune écriture de facture fournisseur.</p>
    </>
  );
}

export default function ApprovisionnementsPage(props: any) {
  return <ProgressiveModuleBoundary title="Approvisionnements" description="Commandes fournisseurs et réceptions."><ApprovisionnementsWorkspace {...props} /></ProgressiveModuleBoundary>;
}
