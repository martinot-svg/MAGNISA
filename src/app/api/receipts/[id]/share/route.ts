import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Reçu invalide." }, { status: 400 });
  }
  const ctx = await requireOrganization();
  const [businessAllowed, exportAllowed] = await Promise.all([
    hasPermission(ctx, "treasury.view"),
    canDocumentAction(ctx, "documents.export", "customer_payment"),
  ]);
  if (!businessAllowed || !exportAllowed) return NextResponse.json({ error: "Accès interdit." }, { status: 403 });

  const { data: receipt, error: receiptError } = await ctx.supabase
    .from("customer_payment_receipts").select("id")
    .eq("id", id).eq("organization_id", ctx.organizationId).maybeSingle();
  if (receiptError) return NextResponse.json({ error: "Impossible de vérifier le reçu." }, { status: 500 });
  if (!receipt) return NextResponse.json({ error: "Reçu introuvable." }, { status: 404 });

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("create_customer_payment_receipt_share_v1", {
    p_org: ctx.organizationId, p_receipt: id, p_token_hash: tokenHash,
    p_expires_at: expiresAt, p_created_by: ctx.user.id,
  });
  const created = Array.isArray(data) ? data[0] : data;
  if (error || !created?.share_id) {
    console.error("Receipt share creation failed", error?.message || "Missing share identifier");
    return NextResponse.json({ error: "Impossible de créer le lien de partage." }, { status: 500 });
  }
  const origin = new URL(_request.url).origin;
  const shareUrl = new URL(`/api/receipts/share/${token}/pdf`, origin).toString();
  const verificationUrl = new URL(`/api/receipts/verify/${token}`, origin).toString();
  return NextResponse.json(
    { id: created.share_id, url: shareUrl, verificationUrl, expiresAt },
    { headers: { "Cache-Control": "no-store" } },
  );
}
