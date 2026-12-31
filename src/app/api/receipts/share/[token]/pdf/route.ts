import { createHash } from "node:crypto";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";
import { renderPaymentReceiptPdf } from "@/lib/pdf/payment-receipt";
import { pdfHttpResponse } from "@/lib/pdf/http-response";
import { createPermanentReceiptVerificationUrl } from "@/lib/receipt-verification";
import { archiveOrReadReceiptPdf, readArchivedReceiptPdf } from "@/lib/storage/customer-payment-document-archive";

const unavailable = () => new NextResponse("Lien de reçu invalide, expiré ou révoqué.", {
  status: 404,
  headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
});

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return unavailable();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return new NextResponse("Service temporairement indisponible.", { status: 503 });

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const publicClient = createSupabaseClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: resolved, error: resolveError } = await publicClient.rpc(
    "resolve_customer_payment_receipt_share_v1",
    { p_token_hash: tokenHash },
  );
  if (resolveError || !Array.isArray(resolved) || resolved.length !== 1) return unavailable();

  const share = resolved[0] as { receipt_id: string; organization_id: string; payment_id: string };
  const admin = createAdminClient();
  const [paymentResult, organizationResult, settingsResult, receiptResult] = await Promise.all([
    admin.from("payments")
      .select("id,reference,amount,method,paid_at,status,invoice_id,customer_id,remitter_name,payment_details,invoices(number,customers(*)),customers(*)")
      .eq("organization_id", share.organization_id).eq("id", share.payment_id).maybeSingle(),
    admin.from("organizations").select("name,currency").eq("id", share.organization_id).single(),
    admin.from("company_settings_member_view")
      .select("legal_name,trade_name,logo_url,logo_storage_path,address,phone,email,tax_id,stat_id,signature_url,stamp_url,slogan,document_theme")
      .eq("organization_id", share.organization_id).maybeSingle(),
    admin.from("customer_payment_receipts").select("id,receipt_number,issued_at,remitter_name,payment_details,remaining_balance_at_issue")
      .eq("organization_id", share.organization_id).eq("id", share.receipt_id).eq("payment_id", share.payment_id).maybeSingle(),
  ]);
  if (paymentResult.error || organizationResult.error || settingsResult.error || receiptResult.error) {
    console.error("Shared receipt data loading failed", {
      payment: paymentResult.error?.message, organization: organizationResult.error?.message,
      settings: settingsResult.error?.message, receipt: receiptResult.error?.message,
    });
    return new NextResponse("Impossible de charger le reçu.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const payment = paymentResult.data as any;
  const organization = organizationResult.data;
  const receipt = receiptResult.data;
  if (!payment || !organization || !receipt || ["cancelled", "canceled", "reversed", "void"].includes(String(payment.status || "").toLowerCase())) {
    return unavailable();
  }

  try {
    const archivedExisting = await readArchivedReceiptPdf(share.organization_id, receipt.id);
    if (archivedExisting) return pdfHttpResponse(archivedExisting, `recu-paiement-${receipt.receipt_number}`, "inline");
    const settings = settingsResult.data as any;
    const logoUrl = await resolveOrganizationLogoUrl(admin, settings || {});
    const invoice = Array.isArray(payment.invoices) ? payment.invoices[0] : payment.invoices;
    const customer = (Array.isArray(payment.customers) ? payment.customers[0] : payment.customers)
      || (Array.isArray(invoice?.customers) ? invoice.customers[0] : invoice?.customers);
    const customerName = customer?.company_name || customer?.legal_name || customer?.name || "Client";
    const buffer = await renderPaymentReceiptPdf({
      company: settings?.trade_name || settings?.legal_name || organization.name || "Entreprise",
      logoUrl, address: settings?.address, phone: settings?.phone, email: settings?.email,
      taxId: settings?.tax_id, statId: settings?.stat_id, signatureUrl: settings?.signature_url,
      stampUrl: settings?.stamp_url, slogan: settings?.slogan, theme: settings?.document_theme,
      receiptNumber: receipt.receipt_number,
      date: String(receipt.issued_at || payment.paid_at || "").slice(0, 10).split("-").reverse().join("/"),
      currency: organization.currency || "MGA", amount: Number(payment.amount || 0),
      remaining: Math.max(0, Number(receipt.remaining_balance_at_issue || 0)),
      customerName, customerTaxId: customer?.tax_id || customer?.nif || null,
      customerStatId: customer?.stat_id || customer?.stat || null,
      customerIsBusiness: ["business", "company", "professional", "b2b"].includes(String(customer?.customer_type || customer?.type || "").toLowerCase())
        || Boolean(customer?.company_name || customer?.legal_name),
      remitter: receipt.remitter_name || null,
      remitterCin: (receipt.payment_details as Record<string, string | null>)?.remitter_cin || null,
      paymentDetails: receipt.payment_details || payment.payment_details || {},
      invoiceNumber: invoice?.number || undefined, method: payment.method || "other",
      externalReference: payment.method === "bank_transfer" ? undefined : payment.reference || undefined,
      verificationUrl: process.env.SUPABASE_SERVICE_ROLE_KEY
        ? createPermanentReceiptVerificationUrl(new URL(_request.url).origin, receipt.id, process.env.SUPABASE_SERVICE_ROLE_KEY)
        : undefined,
    });
    const archivedBuffer = await archiveOrReadReceiptPdf({
      organizationId: share.organization_id, receiptId: receipt.id, bytes: buffer,
      snapshot: {
        receiptNumber: receipt.receipt_number, issuedAt: receipt.issued_at,
        paymentId: payment.id, amount: String(payment.amount || 0),
        currency: organization.currency || "MGA",
        company: settings?.trade_name || settings?.legal_name || organization.name || "Entreprise",
        customerName, invoiceNumber: invoice?.number || null,
      },
    });
    return pdfHttpResponse(archivedBuffer, `recu-paiement-${receipt.receipt_number}`, "inline");
  } catch (error) {
    console.error("Shared receipt PDF rendering failed", error);
    return new NextResponse("La génération du reçu PDF a échoué.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
