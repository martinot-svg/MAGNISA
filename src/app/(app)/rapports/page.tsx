import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, ReportMetricsPanel, ReportTopCustomersPanel } from "@/components/critical-progressive-panels";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";

async function ReportsWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "reports.view");
  return (
    <>
      <div className="pageHead">
        <div><h1>Rapports</h1><p>Synthèses issues des données enregistrées.</p></div>
        <a className="button" href="/api/reports/summary/pdf" target="_blank" rel="noreferrer">Exporter en PDF</a>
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
