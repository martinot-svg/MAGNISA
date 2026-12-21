type CommercialDocumentType = "quote" | "invoice";

export async function loadCommercialDocument(
  supabase: any,
  organizationId: string,
  type: CommercialDocumentType,
  id: string,
) {
  const isQuote = type === "quote";
  const table = isQuote ? "quotes" : "invoices";
  const lineTable = isQuote ? "quote_lines" : "invoice_lines";
  const foreignKey = isQuote ? "quote_id" : "invoice_id";

  const [documentResult, linesResult, organizationResult, settingsResult, templateResult, appearanceResult, commercialSnapshotResult, pricingResult] =
    await Promise.all([
      supabase.from(table).select("*,customers(name,email)")
        .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
      supabase.from(lineTable).select("*")
        .eq("organization_id", organizationId).eq(foreignKey, id).order("sort_order"),
      supabase.from("organizations").select("name,currency")
        .eq("id", organizationId).single(),
      supabase.from("company_settings_member_view").select("*")
        .eq("organization_id", organizationId).maybeSingle(),
      supabase.from("document_templates").select("configuration")
        .eq("organization_id", organizationId).eq("document_type", type)
        .eq("is_default", true).limit(1).maybeSingle(),
      supabase.from("document_appearance_snapshots").select("appearance")
        .eq("organization_id", organizationId).eq("document_type", type)
        .eq("document_id", id).maybeSingle(),
      supabase.from("commercial_document_snapshots").select("payload,payload_md5,captured_at")
        .eq("organization_id", organizationId).eq("document_type", type)
        .eq("document_id", id).maybeSingle(),
      supabase.rpc("get_commercial_pricing_settings", { p_org: organizationId }),
    ]);

  if (
    documentResult.error || linesResult.error || organizationResult.error ||
    settingsResult.error || templateResult.error || appearanceResult.error ||
    commercialSnapshotResult.error
  ) {
    // Fail closed: never render or send a partially populated business document.
    throw new Error("Impossible de charger toutes les données nécessaires au document.");
  }

  if (!documentResult.data) return null;

  const liveDoc = documentResult.data;
  const commercialSnapshot = commercialSnapshotResult.data;
  const snapshotPayload = commercialSnapshot?.payload;
  const hasCommercialSnapshot = Boolean(snapshotPayload?.document && Array.isArray(snapshotPayload?.lines));

  // Once officially issued/sent, the immutable payload takes precedence over all
  // mutable tables. Legacy finalized documents without a snapshot remain readable.
  const useCommercialSnapshot = hasCommercialSnapshot &&
    (isQuote ? liveDoc.status !== "draft" : liveDoc.status !== "draft");
  const doc = useCommercialSnapshot
    ? { ...snapshotPayload.document, customers: snapshotPayload.customer
        ? { name: snapshotPayload.customer.name, email: snapshotPayload.customer.email }
        : null }
    : liveDoc;
  const lines = useCommercialSnapshot ? snapshotPayload.lines : (linesResult.data || []);
  const org = useCommercialSnapshot
    ? { name: snapshotPayload.organization?.name, currency: snapshotPayload.organization?.currency }
    : organizationResult.data;
  const settings = useCommercialSnapshot ? snapshotPayload.company : settingsResult.data;
  const templateConfiguration = useCommercialSnapshot
    ? snapshotPayload.template
    : templateResult.data?.configuration;
  const appearanceSnapshot = appearanceResult.data;

  const storedPricingSnapshot = doc.commercial_pricing_snapshot;
  const isDraft = doc.status === "draft";
  const snapshotMode = storedPricingSnapshot?.amount_display_mode;
  const currentOrganizationMode = Array.isArray(pricingResult.data)
    ? pricingResult.data[0]?.amount_display_mode
    : pricingResult.data?.amount_display_mode;
  const effectiveAmountDisplayMode = storedPricingSnapshot
    ? snapshotMode
    : isDraft && !pricingResult.error
      ? currentOrganizationMode || templateConfiguration?.amountDisplayMode
      : templateConfiguration?.amountDisplayMode;
  const template = templateConfiguration
    ? {
        configuration: {
          ...templateConfiguration,
          ...(effectiveAmountDisplayMode
            ? { amountDisplayMode: effectiveAmountDisplayMode }
            : {}),
        },
      }
    : null;

  return {
    doc,
    lines,
    org,
    settings,
    template,
    snapshot: appearanceSnapshot,
    commercialSnapshot: useCommercialSnapshot ? commercialSnapshot : null,
  };
}
