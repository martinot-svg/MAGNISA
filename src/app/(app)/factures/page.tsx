import { Suspense } from "react";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";
import {
  CommercialPanelSkeleton,
  CommercialWorkspaceSkeleton,
  InvoiceComposerPanel,
  InvoiceListPanel,
} from "@/components/commercial-progressive-panels";

type InvoicePageProps = { searchParams: Promise<{ filtre?: string }> };

async function InvoiceWorkspace({ searchParams }: InvoicePageProps) {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "billing.view");

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Factures</h1>
          <p>Suivi des factures, des brouillons à vérifier, des échéances et des encaissements.</p>
        </div>
        <Suspense fallback={<span className="mg-skeleton" aria-hidden="true" style={{ display: "inline-block", width: 148, height: 40 }} />}>
          <InvoiceComposerPanel ctx={ctx} />
        </Suspense>
      </div>
      <Suspense fallback={<CommercialPanelSkeleton rows={5} />}>
        <InvoiceListPanel ctx={ctx} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

export default function Invoices(props: InvoicePageProps) {
  return (
    <Suspense fallback={<CommercialWorkspaceSkeleton title="Factures" />}>
      <InvoiceWorkspace {...props} />
    </Suspense>
  );
}
