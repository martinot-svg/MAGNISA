import { loadCommercialDocument } from "@/lib/documents/load-commercial-document";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";
import type { PdfData } from "@/lib/pdf/document";

export type CommercialDocumentType = "quote" | "invoice";
export type LoadedCommercialDocument = NonNullable<
  Awaited<ReturnType<typeof loadCommercialDocument>>
>;

/**
 * Converts one organization-scoped commercial document load into the exact
 * immutable input consumed by every outbound PDF channel (preview, download,
 * print and email attachment). Callers must pass the same loaded aggregate
 * rather than rebuilding PDF fields independently.
 */
export async function buildCommercialPdfData(
  supabase: any,
  loaded: LoadedCommercialDocument,
  type: CommercialDocumentType,
): Promise<{ data: PdfData; filename: string }> {
  const { doc, lines, org, settings, template, snapshot } = loaded;
  const captured = snapshot?.appearance as
    | { company?: Record<string, any>; template?: Record<string, any> }
    | undefined;
  const isFinalized = String(doc.status || "").toLowerCase() !== "draft";
  const appearance = isFinalized ? captured : undefined;
  const visual = appearance?.company || settings;
  const logoUrl = await resolveOrganizationLogoUrl(supabase, visual || {}, settings || {});
  const isQuote = type === "quote";

  const data: PdfData = {
    type: isQuote ? "DEVIS" : "FACTURE",
    number: String(doc.number || type),
    company: visual?.trade_name || visual?.legal_name || org?.name || "Entreprise",
    slogan: visual?.slogan,
    companyAddress: visual?.address,
    logoUrl,
    taxId: visual?.tax_id,
    statId: visual?.stat_id,
    registryId: visual?.registry_id,
    bankDetails: visual?.bank_details,
    customer: doc.customers?.name || "Client",
    issueDate: doc.issue_date,
    dueDate: isQuote ? doc.valid_until : doc.due_date,
    lines: lines.map((line: any) => ({
      description: line.description,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unit_price),
      discountPct: Number(line.discount_pct),
      taxRate: Number(line.tax_rate),
      total: Number(line.line_total),
    })),
    subtotal: Number(doc.subtotal),
    discountTotal: Number(doc.discount_total || 0),
    taxTotal: Number(doc.tax_total),
    total: Number(doc.total),
    paidAmount: isQuote ? undefined : Number(doc.paid_amount || 0),
    balanceDue: isQuote ? undefined : Number(doc.balance_due || 0),
    currency: org?.currency || "MGA",
    paymentTerms: visual?.payment_terms,
    legalMentions: visual?.legal_mentions,
    theme: visual?.document_theme || undefined,
    template: appearance ? appearance.template : template?.configuration || undefined,
  };

  return { data, filename: data.number };
}
