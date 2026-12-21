import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, ReportMetricsPanel, ReportTopCustomersPanel } from "@/components/critical-progressive-panels";
import { hasPermission, requirePermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { requireOrganization } from "@/lib/current-org";

async function ReportsWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "reports.view");
  const canExport = await hasPermission(ctx, "reports.export") && await canDocumentAction(ctx, "documents.export", "report");
  const canPrint = await hasPermission(ctx, "reports.export") && await canDocumentAction(ctx, "documents.print", "report");
  return (
    <>
      <div className="pageHead">
        <div><h1>Rapports</h1><p>Synthèses issues des données enregistrées.</p></div>
        {canExport && <a className="button" href="/api/reports/summary/pdf?download=1">Télécharger PDF</a>}{canPrint && <a className="button" href="/api/reports/summary/pdf?print=1" target="_blank" rel="noreferrer">Imprimer</a>}
      </div>
      <Suspense fallback={<CriticalPanelSkeleton title="Indicateurs de gestion" />}>
        <ReportMetricsPanel ctx={ctx} />
      </Suspense>
      <Suspense fallback={<CriticalPanelSkeleton title="Chiffre d'affaires par client" />}>
        <ReportTopCustomersPanel ctx={ctx} />
      </Suspense>
    </>
  );
}

export default function ReportsPage(props: any) {
  return <ProgressiveModuleBoundary title="Rapports" description="Chargement progressif de l’espace Rapports."><ReportsWorkspace {...props} /></ProgressiveModuleBoundary>;
}
