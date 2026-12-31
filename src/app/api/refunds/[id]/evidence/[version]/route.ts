import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id, version: rawVersion } = await params;
  const version = Number(rawVersion);
  if (!UUID.test(id) || !Number.isSafeInteger(version) || version < 1) {
    return NextResponse.json({ error: "Référence de justificatif invalide." }, { status: 400 });
  }
  const ctx = await requireOrganization();
  if (!(await hasPermission(ctx, "treasury.view"))) {
    return NextResponse.json({ error: "Accès interdit." }, { status: 403 });
  }
  const admin = createAdminClient();
  const { data: evidence, error } = await admin
    .from("customer_payment_refund_evidence_versions")
    .select("object_path,original_filename,mime_type,organization_id")
    .eq("organization_id", ctx.organizationId).eq("refund_id", id).eq("version", version).maybeSingle();
  if (error) return NextResponse.json({ error: "Lecture du justificatif impossible." }, { status: 500 });
  if (!evidence) return NextResponse.json({ error: "Justificatif introuvable." }, { status: 404 });
  const { data: signed, error: signedError } = await admin.storage
    .from("customer-payment-documents").createSignedUrl(evidence.object_path, 60, { download: evidence.original_filename });
  if (signedError || !signed?.signedUrl) return NextResponse.json({ error: "Lien sécurisé indisponible." }, { status: 503 });
  return NextResponse.json({ url: signed.signedUrl, expiresIn: 60, mimeType: evidence.mime_type }, {
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
