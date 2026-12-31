import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";
import { renderPaymentReceiptPdf } from "@/lib/pdf/payment-receipt";
import { pdfHttpResponse } from "@/lib/pdf/http-response";
import { createPermanentReceiptVerificationUrl } from "@/lib/receipt-verification";
import { archiveOrReadReceiptPdf, readArchivedReceiptPdf } from "@/lib/storage/customer-payment-document-archive";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireOrganization();
  const url = new URL(request.url);
  const printRequested = url.searchParams.get("print") === "1";
  const action = printRequested ? "documents.print" : "documents.export";
  const [businessAllowed, documentAllowed] = await Promise.all([
    hasPermission(ctx, "treasury.view"),
    canDocumentAction(ctx, action, "customer_payment"),
  ]);
  if (!businessAllowed || !documentAllowed) return new NextResponse("Accès interdit.", { status: 403 });

  const { supabase, organizationId } = ctx;
  const [paymentResult, organizationResult, settingsResult, receiptResult] = await Promise.all([
    supabase.from("payments")
      .select("id,magnisa_reference,reference,amount,method,paid_at,status,invoice_id,customer_id,remitter_name,payment_details,invoices(number,customers(*)),customers(*)")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    supabase.from("organizations").select("name,currency").eq("id", organizationId).single(),
    supabase.from("company_settings_member_view")
      .select("legal_name,trade_name,logo_url,logo_storage_path,address,phone,email,tax_id,stat_id,signature_url,stamp_url,slogan,document_theme")
      .eq("organization_id", organizationId).maybeSingle(),
    supabase.from("customer_payment_receipts").select("id,receipt_number,issued_at,remitter_name,payment_details,remaining_balance_at_issue")
      .eq("organization_id", organizationId).eq("payment_id", id).maybeSingle(),
  ]);
  if (paymentResult.error || organizationResult.error || settingsResult.error || receiptResult.error) {
    console.error("Payment receipt data loading failed", {
      payment: paymentResult.error?.message, organization: organizationResult.error?.message,
      settings: settingsResult.error?.message, receipt: receiptResult.error?.message,
    });
    return new NextResponse("Impossible de charger les données du reçu.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const payment = paymentResult.data as any;
  if (!payment || !organizationResult.data) return new NextResponse("Paiement introuvable.", { status: 404 });
  if (!receiptResult.data) return new NextResponse("Reçu officiel introuvable pour ce paiement.", { status: 404 });
  if (["cancelled", "canceled", "reversed", "void"].includes(String(payment.status || "").toLowerCase())) {
    return new NextResponse("Un paiement annulé ou contrepassé ne peut pas produire un reçu valide.", { status: 409, headers: { "Cache-Control": "private, no-store" } });
  }

  try {
    const archivedExisting = await readArchivedReceiptPdf(organizationId, receiptResult.data.id);
    if (archivedExisting) {
      const download = !printRequested && url.searchParams.get("download") === "1";
      return pdfHttpResponse(archivedExisting, `recu-paiement-${receiptResult.data.receipt_number}`, download ? "attachment" : "inline");
    }
    const settings = settingsResult.data as any;
    const logoUrl = await resolveOrganizationLogoUrl(supabase, settings || {});
    const invoice = Array.isArray(payment.invoices) ? payment.invoices[0] : payment.invoices;
    const customer = (Array.isArray(payment.customers) ? payment.customers[0] : payment.customers)
      || (Array.isArray(invoice?.customers) ? invoice.customers[0] : invoice?.customers);
    const customerName = customer?.company_name || customer?.legal_name || customer?.name || "Client";
    const receiptNumber = receiptResult.data.receipt_number;
    const buffer = await renderPaymentReceiptPdf({
      company: settings?.trade_name || settings?.legal_name || organizationResult.data.name || "Entreprise",
      logoUrl, address: settings?.address, phone: settings?.phone, email: settings?.email,
      taxId: settings?.tax_id, statId: settings?.stat_id, signatureUrl: settings?.signature_url,
      stampUrl: settings?.stamp_url, slogan: settings?.slogan, theme: settings?.document_theme,
      receiptNumber, date: String(receiptResult.data.issued_at || payment.paid_at || "").slice(0, 10).split("-").reverse().join("/"),
      currency: organizationResult.data.currency || "MGA", amount: Number(payment.amount || 0),
      remaining: Math.max(0, Number(receiptResult.data.remaining_balance_at_issue || 0)),
      customerName, customerTaxId: customer?.tax_id || customer?.nif || null,
      customerStatId: customer?.stat_id || customer?.stat || null,
      customerIsBusiness: ["business", "company", "professional", "b2b"].includes(String(customer?.customer_type || customer?.type || "").toLowerCase())
        || Boolean(customer?.company_name || customer?.legal_name),
      remitter: receiptResult.data.remitter_name || null,
      remitterCin: (receiptResult.data.payment_details as Record<string, string | null>)?.remitter_cin || null,
      paymentDetails: receiptResult.data.payment_details || payment.payment_details || {},
      invoiceNumber: invoice?.number || undefined, method: payment.method || "other",
      externalReference: payment.method === "bank_transfer" ? undefined : payment.reference || undefined,
      verificationUrl: process.env.SUPABASE_SERVICE_ROLE_KEY
        ? createPermanentReceiptVerificationUrl(url.origin, receiptResult.data.id, process.env.SUPABASE_SERVICE_ROLE_KEY)
        : undefined,
    });
    const archivedBuffer = await archiveOrReadReceiptPdf({
      organizationId, receiptId: receiptResult.data.id, bytes: buffer, createdBy: ctx.user.id,
      snapshot: {
        receiptNumber, issuedAt: receiptResult.data.issued_at,
        paymentId: payment.id, amount: String(payment.amount || 0),
        currency: organizationResult.data.currency || "MGA",
        company: settings?.trade_name || settings?.legal_name || organizationResult.data.name || "Entreprise",
        customerName, invoiceNumber: invoice?.number || null,
      },
    });
    const download = !printRequested && url.searchParams.get("download") === "1";
    return pdfHttpResponse(archivedBuffer, `recu-paiement-${receiptNumber}`, download ? "attachment" : "inline");
  } catch (error) {
    console.error("Payment receipt PDF rendering failed", error);
    return new NextResponse("La génération du reçu de paiement PDF a échoué.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
