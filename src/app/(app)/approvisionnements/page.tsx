import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, ProcurementComposerPanel, ProcurementOrdersPanel } from "@/components/critical-progressive-panels";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission, hasPermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { GoodsReceiptsPanel } from "@/components/goods-receipts-panel";

async function ApprovisionnementsWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "inventory.view");
  const canManage = await hasPermission(ctx, "inventory.manage");
  const [[canExportDocument, canPrintDocument], [canExportReceipt, canPrintReceipt]] = await Promise.all([
    Promise.all([
      canDocumentAction(ctx, "documents.export", "purchase_order"),
      canDocumentAction(ctx, "documents.print", "purchase_order"),
    ]),
    Promise.all([
      canDocumentAction(ctx, "documents.export", "goods_receipt"),
      canDocumentAction(ctx, "documents.print", "goods_receipt"),
    ]),
  ]);
  return (
    <>
      <div className="pageHead">
        <div><h1>Approvisionnements</h1><p>Commandes fournisseurs, réceptions partielles et entrées de stock validées.</p></div>
        {canManage && <div className="actions"><Suspense fallback={<span className="button" aria-disabled="true">Préparation de la commande…</span>}><ProcurementComposerPanel ctx={ctx} /></Suspense></div>}
      </div>
      <Suspense fallback={<CriticalPanelSkeleton title="Commandes fournisseurs et réceptions" />}>
        <ProcurementOrdersPanel ctx={ctx} canManage={canManage} canExportDocument={canExportDocument} canPrintDocument={canPrintDocument} />
      </Suspense>
      <section className="section">
        <div className="pageHead"><div><h2>Bons de réception</h2><p>Historique des réceptions validées et traçabilité des quantités réellement entrées.</p></div></div>
        <Suspense fallback={<CriticalPanelSkeleton title="Bons de réception" />}>
          <GoodsReceiptsPanel ctx={ctx} canExportDocument={canExportReceipt} canPrintDocument={canPrintReceipt} />
        </Suspense>
      </section>
      <p className="muted">Une réception validée crée un mouvement de stock uniquement pour les biens appartenant à l'entreprise et suivis en quantité. Elle ne crée aucune écriture de facture fournisseur.</p>
    </>
  );
}

export default function ApprovisionnementsPage(props: any) {
  return <ProgressiveModuleBoundary title="Approvisionnements" description="Commandes fournisseurs et réceptions."><ApprovisionnementsWorkspace {...props} /></ProgressiveModuleBoundary>;
}
