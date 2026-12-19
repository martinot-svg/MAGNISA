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

  const [documentResult, linesResult, organizationResult, settingsResult, templateResult, snapshotResult, pricingResult] =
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
      supabase.rpc("get_commercial_pricing_settings", { p_org: organizationId }),
    ]);

  if (
    documentResult.error || linesResult.error || organizationResult.error ||
    settingsResult.error || templateResult.error || snapshotResult.error
  ) {
    // Fail closed: never render or send a partially populated business document.
    throw new Error("Impossible de charger toutes les données nécessaires au document.");
  }

  if (!documentResult.data) return null;

  const doc = documentResult.data;
  const appearanceSnapshot = snapshotResult.data;
  const storedPricingSnapshot = doc.commercial_pricing_snapshot;
  const isDraft = doc.status === "draft";
  const snapshotMode = storedPricingSnapshot?.amount_display_mode;
  const currentOrganizationMode = Array.isArray(pricingResult.data)
    ? pricingResult.data[0]?.amount_display_mode
    : pricingResult.data?.amount_display_mode;
  // Finalized legacy documents keep their historical template until they have a
  // real fiscal snapshot. Drafts use the organization's current central setting.
  const effectiveAmountDisplayMode = storedPricingSnapshot
    ? snapshotMode
    : isDraft && !pricingResult.error
      ? currentOrganizationMode || templateResult.data?.configuration?.amountDisplayMode
      : templateResult.data?.configuration?.amountDisplayMode;
  const template = templateResult.data
    ? {
        ...templateResult.data,
        configuration: {
          ...(templateResult.data.configuration || {}),
          ...(effectiveAmountDisplayMode
            ? { amountDisplayMode: effectiveAmountDisplayMode }
            : {}),
        },
      }
    : templateResult.data;

  return {
    doc,
    lines: linesResult.data || [],
    org: organizationResult.data,
    settings: settingsResult.data,
    template,
    snapshot: appearanceSnapshot,
  };
}
