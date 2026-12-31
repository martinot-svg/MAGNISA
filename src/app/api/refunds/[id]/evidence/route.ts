import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import { archiveRefundEvidence, detectEvidenceMime, CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES } from "@/lib/storage/customer-payment-document-archive";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Remboursement invalide." }, { status: 400 });
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES + 256 * 1024) {
    return NextResponse.json({ error: "La requête dépasse la taille autorisée." }, { status: 413 });
  }
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payments.record");
  const { data: refund, error: refundError } = await ctx.supabase
    .from("customer_payment_refunds").select("id")
    .eq("organization_id", ctx.organizationId).eq("id", id).maybeSingle();
  if (refundError) return NextResponse.json({ error: "Vérification du remboursement impossible." }, { status: 500 });
  if (!refund) return NextResponse.json({ error: "Remboursement introuvable." }, { status: 404 });

  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: "Formulaire de fichier invalide." }, { status: 400 }); }
  const file = form.get("file");
  const reason = String(form.get("reason") || "").trim();
  if (!(file instanceof File) || file.size < 1 || file.size > CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES
    || reason.length < 3 || reason.length > 500) {
    return NextResponse.json({ error: "Fichier requis (10 Mo maximum) et motif de 3 à 500 caractères obligatoires." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectEvidenceMime(bytes);
  if (!mimeType) return NextResponse.json({ error: "Format refusé : seuls les vrais PDF, JPEG et PNG sont acceptés." }, { status: 415 });
  try {
    const archived = await archiveRefundEvidence({
      organizationId: ctx.organizationId, refundId: id,
      filename: file.name, bytes, mimeType, reason, createdBy: ctx.user.id,
    });
    return NextResponse.json(archived, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Refund evidence archive failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Archivage impossible." }, { status: 500 });
  }
}
