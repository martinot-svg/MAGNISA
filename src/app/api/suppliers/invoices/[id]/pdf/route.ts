import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";
import { renderSupplierInvoiceRecordPdf } from "@/lib/pdf/supplier-invoice-record";
import { pdfHttpResponse } from "@/lib/pdf/http-response";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const ctx = await requireOrganization();
  const printRequested = new URL(request.url).searchParams.get("print") === "1";
  const action = printRequested ? "documents.print" : "documents.export";
  const [businessAllowed, documentAllowed] = await Promise.all([
    hasPermission(ctx, "suppliers.view"),
    canDocumentAction(ctx, action, "supplier_invoice"),
  ]);
  if (!businessAllowed || !documentAllowed) {
    return new NextResponse("Accès interdit.", { status: 403 });
  }

  const { supabase, organizationId } = ctx;
  const [invoiceResult, organizationResult, settingsResult] = await Promise.all([
    supabase.from("supplier_invoices")
      .select("*,suppliers(name,email,phone,address)")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    supabase.from("organizations").select("name,currency").eq("id", organizationId).single(),
    supabase.from("company_settings_member_view")
      .select("trade_name,legal_name,document_theme,logo_url,logo_storage_path,logo_inverse_storage_path")
      .eq("organization_id", organizationId).maybeSingle(),
  ]);

  if (invoiceResult.error || organizationResult.error || settingsResult.error) {
    console.error("Supplier invoice PDF data loading failed", {
      invoice: invoiceResult.error?.message,
      organization: organizationResult.error?.message,
      settings: settingsResult.error?.message,
    });
    return new NextResponse("Impossible de charger les données de la facture fournisseur.", {
      status: 500, headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (!invoiceResult.data || !organizationResult.data) {
    return new NextResponse("Facture fournisseur introuvable.", { status: 404 });
  }

  const settings = settingsResult.data;
  try {
    const logoUrl = await resolveOrganizationLogoUrl(supabase, settings || {});
    const buffer = await renderSupplierInvoiceRecordPdf({
      company: settings?.trade_name || settings?.legal_name || organizationResult.data.name || "Entreprise",
      currency: organizationResult.data.currency || "MGA",
      logoUrl,
      theme: settings?.document_theme,
      supplier: invoiceResult.data.suppliers || { name: "Fournisseur non renseigné" },
      invoice: invoiceResult.data,
    });
    const download = !printRequested && new URL(request.url).searchParams.get("download") === "1";
    return pdfHttpResponse(buffer, `fiche-facture-fournisseur-${invoiceResult.data.supplier_number}`, download ? "attachment" : "inline");
  } catch (error) {
    console.error("Supplier invoice PDF rendering failed", error);
    return new NextResponse("La génération de la fiche PDF fournisseur a échoué.", {
      status: 500, headers: { "Cache-Control": "private, no-store" },
    });
  }
}
