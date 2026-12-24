import { createHash } from "node:crypto";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const unavailable = () => NextResponse.json(
  { valid: false, message: "Reçu introuvable, expiré ou révoqué." },
  {
    status: 404,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  },
);

const unavailableService = () => NextResponse.json(
  { message: "Service temporairement indisponible." },
  { status: 503, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
);

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return unavailable();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return unavailableService();

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const publicClient = createSupabaseClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: resolved, error } = await publicClient.rpc(
    "resolve_customer_payment_receipt_share_v1",
    { p_token_hash: tokenHash },
  );
  if (error || !Array.isArray(resolved) || resolved.length !== 1) return unavailable();

  const share = resolved[0] as { receipt_id: string; organization_id: string; payment_id: string };
  const admin = createAdminClient();
  const [receiptResult, paymentResult, organizationResult] = await Promise.all([
    admin.from("customer_payment_receipts")
      .select("receipt_number,issued_at")
      .eq("id", share.receipt_id)
      .eq("organization_id", share.organization_id)
      .eq("payment_id", share.payment_id)
      .maybeSingle(),
    admin.from("payments")
      .select("amount,status")
      .eq("id", share.payment_id)
      .eq("organization_id", share.organization_id)
      .maybeSingle(),
    admin.from("organizations")
      .select("name,currency")
      .eq("id", share.organization_id)
      .maybeSingle(),
  ]);

  if (receiptResult.error || paymentResult.error || organizationResult.error) {
    console.error("Public receipt verification lookup failed", {
      receipt: receiptResult.error?.message,
      payment: paymentResult.error?.message,
      organization: organizationResult.error?.message,
    });
    return unavailableService();
  }

  const receipt = receiptResult.data;
  const payment = paymentResult.data;
  const organization = organizationResult.data;
  if (!receipt || !payment || !organization
    || ["cancelled", "canceled", "reversed", "void"].includes(String(payment.status || "").toLowerCase())) {
    return unavailable();
  }

  return NextResponse.json(
    {
      valid: true,
      receipt: {
        number: receipt.receipt_number,
        issuedAt: receipt.issued_at,
        amount: Number(payment.amount || 0),
        currency: organization.currency || "MGA",
        company: organization.name,
      },
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    },
  );
}
