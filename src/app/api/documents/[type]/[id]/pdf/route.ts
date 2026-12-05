import {canDocumentAction} from "@/lib/document-permissions";
import {hasPermission} from "@/lib/permissions";
import {NextResponse} from "next/server";
import {requireOrganization} from "@/lib/current-org";
import {renderPdf} from "@/lib/pdf/document";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";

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

  const isQuote = type === "quote";
  const table = isQuote ? "quotes" : "invoices";
  const lineTable = isQuote ? "quote_lines" : "invoice_lines";
  const foreignKey = isQuote ? "quote_id" : "invoice_id";

  const [
    { data: doc, error: docError },
    { data: lines, error: linesError },
    { data: org, error: orgError },
    { data: settings, error: settingsError },
    { data: template, error: templateError },
    { data: snapshot, error: snapshotError },
  ] = await Promise.all([
    supabase.from(table).select("*,customers(name)")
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
  ]);

  // A database failure must never be disguised as a valid, partially populated PDF.
  if (docError || linesError || orgError || settingsError || templateError || snapshotError) {
    return new NextResponse("Impossible de charger toutes les données nécessaires au document PDF.", {
      status: 500,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (!doc) return new NextResponse("Document introuvable.", { status: 404 });

  const captured = snapshot?.appearance as
    | { company?: Record<string, any>; template?: Record<string, any> }
    | undefined;
  // Drafts follow the latest company identity and style. Finalized documents retain
  // their captured appearance for historical reproducibility.
  const isFinalized = String(doc.status || "").toLowerCase() !== "draft";
  const appearance = isFinalized ? captured : undefined;
  const visual = appearance?.company || settings;
  const logoUrl = await resolveOrganizationLogoUrl(supabase, visual || {}, settings || {});

  let buffer: Buffer;
  try {
    buffer = await renderPdf({
      type: isQuote ? "DEVIS" : "FACTURE",
      number: doc.number,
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
      lines: (lines || []).map((line: any) => ({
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
    });
  } catch {
    return new NextResponse("La génération du PDF a échoué. Réessayez après vérification du modèle documentaire.", {
      status: 500,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const download = !printRequested && new URL(request.url).searchParams.get("download") === "1";
  const safeNumber = String(doc.number || type).replace(/[^a-zA-Z0-9._-]/g, "-");
  const filename = `${safeNumber}.pdf`;
  return new NextResponse(buffer as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
