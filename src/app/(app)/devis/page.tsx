import { Suspense } from "react";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";
import {
  CommercialPanelSkeleton,
  CommercialWorkspaceSkeleton,
  QuoteComposerPanel,
  QuoteListPanel,
} from "@/components/commercial-progressive-panels";

async function QuoteWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "sales.view");

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Devis</h1>
          <p>Brouillon, envoi, acceptation et conversion en facture.</p>
        </div>
        <Suspense fallback={<span className="mg-skeleton" aria-hidden="true" style={{ display: "inline-block", width: 148, height: 40 }} />}>
          <QuoteComposerPanel ctx={ctx} />
        </Suspense>
      </div>
      <Suspense fallback={<CommercialPanelSkeleton rows={5} />}>
        <QuoteListPanel ctx={ctx} />
      </Suspense>
    </>
  );
}

export default function Quotes() {
  return (
    <Suspense fallback={<CommercialWorkspaceSkeleton title="Devis" />}>
      <QuoteWorkspace />
    </Suspense>
  );
}
