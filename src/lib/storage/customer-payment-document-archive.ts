import { createHash, randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const CUSTOMER_PAYMENT_DOCUMENT_BUCKET = "customer-payment-documents";
export const CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export type EvidenceMime = "application/pdf" | "image/jpeg" | "image/png";

export function detectEvidenceMime(bytes: Uint8Array): EvidenceMime | null {
  if (bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  return null;
}

export function safeEvidenceFilename(input: string): string {
  const normalized = input.normalize("NFKC").replace(/[\/\\\u0000-\u001F\u007F]/g, "_").trim().slice(0, 180);
  return normalized || "justificatif";
}

export async function archiveRefundEvidence(input: {
  organizationId: string;
  refundId: string;
  filename: string;
  bytes: Uint8Array;
  mimeType: EvidenceMime;
  reason: string;
  createdBy: string;
}) {
  if (input.bytes.byteLength < 1 || input.bytes.byteLength > CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES) {
    throw new Error("Le justificatif doit peser entre 1 octet et 10 Mo.");
  }
  if (detectEvidenceMime(input.bytes) !== input.mimeType) {
    throw new Error("Le contenu réel du fichier ne correspond pas à son type déclaré.");
  }
  const extension = input.mimeType === "application/pdf" ? "pdf" : input.mimeType === "image/jpeg" ? "jpg" : "png";
  const admin = createAdminClient();
  // Unique object keys prevent concurrent uploads from colliding before the database assigns a version.
  const objectPath = `${input.organizationId}/refunds/${input.refundId}/v-upload-${randomUUID()}.${extension}`;
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const { error: uploadError } = await admin.storage.from(CUSTOMER_PAYMENT_DOCUMENT_BUCKET).upload(
    objectPath,
    Buffer.from(input.bytes),
    { contentType: input.mimeType, cacheControl: "private, max-age=0", upsert: false },
  );
  if (uploadError) throw new Error("Le stockage privé du justificatif a échoué.");
  const { data, error } = await admin.rpc("register_customer_payment_refund_evidence_version_v1", {
    p_org: input.organizationId,
    p_refund: input.refundId,
    p_object_path: objectPath,
    p_filename: safeEvidenceFilename(input.filename),
    p_mime_type: input.mimeType,
    p_sha256: sha256,
    p_byte_size: input.bytes.byteLength,
    p_reason: input.reason.trim(),
    p_created_by: input.createdBy,
  });
  if (error || !Number.isInteger(Number(data))) {
    // The key is unique to this request, so only this unregistered object is eligible for cleanup.
    const { error: cleanupError } = await admin.storage.from(CUSTOMER_PAYMENT_DOCUMENT_BUCKET).remove([objectPath]);
    if (cleanupError) console.error("Refund evidence orphan cleanup failed", { refundId: input.refundId });
    throw new Error("L'enregistrement immuable des métadonnées du justificatif a échoué.");
  }
  return { version: Number(data), sha256, byteSize: input.bytes.byteLength, mimeType: input.mimeType };
}

export async function readArchivedReceiptPdf(organizationId: string, receiptId: string): Promise<Buffer | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("customer_payment_receipt_versions")
    .select("object_path,sha256,byte_size")
    .eq("organization_id", organizationId)
    .eq("receipt_id", receiptId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Impossible de lire l'historique des versions du reçu.");
  if (!data) return null;
  const { data: object, error: downloadError } = await admin.storage
    .from(CUSTOMER_PAYMENT_DOCUMENT_BUCKET).download(data.object_path);
  if (downloadError || !object) throw new Error("La version PDF archivée est indisponible.");
  const bytes = Buffer.from(await object.arrayBuffer());
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (bytes.byteLength !== Number(data.byte_size) || actualHash !== data.sha256) {
    throw new Error("L'empreinte SHA-256 du reçu archivé ne correspond plus aux métadonnées.");
  }
  return bytes;
}

export async function archiveOrReadReceiptPdf(input: {
  organizationId: string;
  receiptId: string;
  bytes: Uint8Array;
  snapshot: Record<string, unknown>;
  createdBy?: string | null;
}) {
  const admin = createAdminClient();
  const readLatest = () => readArchivedReceiptPdf(input.organizationId, input.receiptId);
  const existing = await readLatest();
  if (existing) return existing;

  const bytes = Buffer.from(input.bytes);
  if (bytes.length < 5 || bytes.length > CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES
    || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Le document généré n'est pas un PDF valide ou dépasse 10 Mo.");
  }
  const objectPath = `${input.organizationId}/receipts/${input.receiptId}/v-upload-${randomUUID()}.pdf`;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const { error: uploadError } = await admin.storage.from(CUSTOMER_PAYMENT_DOCUMENT_BUCKET).upload(
    objectPath, bytes, { contentType: "application/pdf", cacheControl: "private, max-age=0", upsert: false },
  );
  if (uploadError) {
    const raced = await readLatest();
    if (raced) return raced;
    throw new Error("L'archivage privé du reçu a échoué.");
  }
  const { error: registerError } = await admin.rpc("register_customer_payment_receipt_version_v1", {
    p_org: input.organizationId, p_receipt: input.receiptId, p_object_path: objectPath,
    p_sha256: sha256, p_byte_size: bytes.length, p_snapshot: input.snapshot,
    p_reason: "Version initiale émise automatiquement",
    p_created_by: input.createdBy ?? null,
  });
  if (registerError) {
    const raced = await readLatest();
    if (raced) {
      const { data: registered, error: lookupError } = await admin.from("customer_payment_receipt_versions")
        .select("id").eq("organization_id", input.organizationId).eq("receipt_id", input.receiptId)
        .eq("object_path", objectPath).maybeSingle();
      if (!lookupError && !registered) {
        const { error: cleanupError } = await admin.storage.from(CUSTOMER_PAYMENT_DOCUMENT_BUCKET).remove([objectPath]);
        if (cleanupError) console.error("Receipt archive orphan cleanup failed", { receiptId: input.receiptId });
      }
      return raced;
    }
    const { error: cleanupError } = await admin.storage.from(CUSTOMER_PAYMENT_DOCUMENT_BUCKET).remove([objectPath]);
    if (cleanupError) console.error("Receipt archive orphan cleanup failed", { receiptId: input.receiptId });
    throw new Error("L'enregistrement de la version immuable du reçu a échoué.");
  }
  const archived = await readLatest();
  if (!archived) throw new Error("La version du reçu vient d'être enregistrée mais reste introuvable.");
  return archived;
}
