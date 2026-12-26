import { createHash, createHmac } from "node:crypto";
import { isIP } from "node:net";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyPermanentReceiptVerificationToken } from "@/lib/receipt-verification";

const privateResponseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

const unavailable = () => NextResponse.json(
  { valid: false, message: "Reçu introuvable, expiré ou révoqué." },
  { status: 404, headers: privateResponseHeaders },
);

const unavailableService = () => NextResponse.json(
  { message: "Service temporairement indisponible." },
  { status: 503, headers: privateResponseHeaders },
);

const tooManyRequests = (retryAfterSeconds: number) => NextResponse.json(
  { message: "Trop de demandes de vérification. Réessayez plus tard." },
  {
    status: 429,
    headers: {
      ...privateResponseHeaders,
      "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))),
    },
  },
);

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return unavailableService();

  // Vercel overwrites x-forwarded-for with the visitor IP. Do not trust
  // arbitrary client-provided IP headers on other hosting platforms.
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const clientIp = forwardedIp || realIp
    || (process.env.NODE_ENV !== "production" ? "127.0.0.1" : null);
  if (!clientIp || isIP(clientIp) === 0) return unavailableService();

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return unavailableService();
  }

  // A keyed digest allows a shared database bucket without retaining raw IPs.
  const clientKeyHash = createHmac("sha256", serviceRoleKey).update(clientIp).digest("hex");
  const { data: limitData, error: limitError } = await admin.rpc(
    "consume_customer_receipt_verification_rate_limit_v1",
    {
      p_client_key_hash: clientKeyHash,
      p_window_seconds: 60,
      p_max_requests: 30,
    },
  );
  const limit = Array.isArray(limitData) ? limitData[0] : limitData;
  if (limitError || !limit || typeof limit.allowed !== "boolean") {
    console.error("Public receipt verification rate-limit check failed");
    return unavailableService();
  }
  if (!limit.allowed) return tooManyRequests(Number(limit.retry_after_seconds) || 60);

  const permanentReceiptId = verifyPermanentReceiptVerificationToken(token, serviceRoleKey);
  if (permanentReceiptId) {
    const { data: receipt, error: receiptError } = await admin
      .from("customer_payment_receipts")
      .select("receipt_number,issued_at,payment_id,organization_id")
      .eq("id", permanentReceiptId)
      .maybeSingle();
    if (receiptError) return unavailableService();
    if (!receipt) return unavailable();
    const [paymentLookup, organizationLookup] = await Promise.all([
      admin.from("payments").select("amount,status")
        .eq("id", receipt.payment_id).eq("organization_id", receipt.organization_id).maybeSingle(),
      admin.from("organizations").select("name,currency")
        .eq("id", receipt.organization_id).maybeSingle(),
    ]);
    if (paymentLookup.error || organizationLookup.error) return unavailableService();
    const payment = paymentLookup.data;
    const organization = organizationLookup.data;
    if (!payment || !organization
      || !["confirmed", "reconciled"].includes(String(payment.status || "").toLowerCase())) {
      return unavailable();
    }
    return NextResponse.json({
      valid: true,
      receipt: {
        number: receipt.receipt_number,
        issuedAt: receipt.issued_at,
        amount: String(payment.amount ?? "0"),
        currency: organization.currency || "MGA",
        company: organization.name,
      },
    }, { status: 200, headers: privateResponseHeaders });
  }

  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return unavailable();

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
    || !["confirmed", "reconciled"].includes(String(payment.status || "").toLowerCase())) {
    return unavailable();
  }

  return NextResponse.json(
    {
      valid: true,
      receipt: {
        number: receipt.receipt_number,
        issuedAt: receipt.issued_at,
        // Preserve PostgreSQL numeric precision for large monetary values.
        amount: String(payment.amount ?? "0"),
        currency: organization.currency || "MGA",
        company: organization.name,
      },
    },
    { status: 200, headers: privateResponseHeaders },
  );
}
