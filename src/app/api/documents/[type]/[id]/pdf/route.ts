import {canDocumentAction} from "@/lib/document-permissions";
import {hasPermission} from "@/lib/permissions";
import {NextResponse} from "next/server";
import {requireOrganization} from "@/lib/current-org";
import {renderPdf} from "@/lib/pdf/document";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";
import {loadCommercialDocument} from "@/lib/documents/load-commercial-document";
import {pdfHttpResponse} from "@/lib/pdf/http-response";

type DocumentType = "quote" | "invoice";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ type: string; id: string }> },
) {
  const { type, id } = await params;
  if (type !== "quote" && type !== "invoice") {
    return new NextResponse("Type de document invalide.", { status: 400 });
  }

  const ctx = await requireOrganization();
  const { supabase, organizationId } = ctx;
  const documentType = type as DocumentType;
  const printRequested = new URL(request.url).searchParams.get("print") === "1";
  const documentActionAllowed = await canDocumentAction(
    ctx,
    printRequested ? "documents.print" : "documents.export",
    documentType,
  );
  const allowed =
    documentActionAllowed &&
    (await hasPermission(ctx, type === "quote" ? "sales.view" : "billing.view"));
  if (!allowed) return new NextResponse("Accès interdit.", { status: 403 });

  let loaded: Awaited<ReturnType<typeof loadCommercialDocument>>;
  try {
    loaded = await loadCommercialDocument(supabase, organizationId, documentType, id);
  } catch (error) {
    console.error("Commercial document PDF data loading failed", error);
    return new NextResponse("Impossible de charger toutes les données nécessaires au document PDF.", {
      status: 500,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (!loaded) return new NextResponse("Document introuvable.", { status: 404 });

  const {doc,lines,org,settings,template,snapshot} = loaded;
  const isQuote = type === "quote";
  const captured = snapshot?.appearance as
    | { company?: Record<string, any>; template?: Record<string, any> }
    | undefined;
  const isFinalized = String(doc.status || "").toLowerCase() !== "draft";
  const appearance = isFinalized ? captured : undefined;
  const visual = appearance?.company || settings;

  const pdfData = {
    type: isQuote ? "DEVIS" as const : "FACTURE" as const,
    number: doc.number,
    company: visual?.trade_name || visual?.legal_name || org?.name || "Entreprise",
    slogan: visual?.slogan,
    companyAddress: visual?.address,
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

  let buffer: Buffer;
  let logoUrl: string | null = null;
  try {
    try {
      logoUrl = await resolveOrganizationLogoUrl(supabase, visual || {}, settings || {});
    } catch (error) {
      // A missing or temporarily unavailable private logo must not prevent
      // the user from receiving the commercial document itself.
      console.error("Commercial document PDF logo resolution failed; rendering without logo", error);
    }

    try {
      buffer = await renderPdf({ ...pdfData, logoUrl });
    } catch (error) {
      if (!logoUrl) throw error;
      console.error("Commercial document PDF rendering failed with logo; retrying without logo", error);
      buffer = await renderPdf({ ...pdfData, logoUrl: null });
    }
  } catch (error) {
    console.error("Commercial document PDF rendering failed", error);
    return new NextResponse("La génération du PDF a échoué. Réessayez après vérification du modèle documentaire.", {
      status: 500,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const download = !printRequested && new URL(request.url).searchParams.get("download") === "1";
  return pdfHttpResponse(buffer, String(doc.number || type), download ? "attachment" : "inline");
}
