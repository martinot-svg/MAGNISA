import { createHash } from "node:crypto";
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
  const normalized = input.normalize("NFKC").replace(/[\\/\\0-\\x1f\\x7f]/g, "_").trim().slice(0, 180);
  return normalized || "justificatif";
}

export async function archiveRefundEvidence(input: {
  organizationId: string;
  refundId: string;
  userId: string;
  filename: string;
  bytes: Uint8Array;
  mimeType: EvidenceMime;
  reason: string;
}) {
  if (input.bytes.byteLength < 1 || input.bytes.byteLength > CUSTOMER_PAYMENT_DOCUMENT_MAX_BYTES) {
    throw new Error("Le justificatif doit peser entre 1 octet et 10 Mo.");
  }
  if (detectEvidenceMime(input.bytes) !== input.mimeType) {
    throw new Error("Le contenu réel du fichier ne correspond pas à son type déclaré.");
  }
  const extension = input.mimeType === "application/pdf" ? "pdf" : input.mimeType === "image/jpeg" ? "jpg" : "png";
  const admin = createAdminClient();
  const { data: latest, error: latestError } = await admin
    .from("customer_payment_refund_evidence_versions")
    .select("version")
    .eq("organization_id", input.organizationId)
    .eq("refund_id", input.refundId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw new Error("Impossible de lire l'historique des justificatifs.");
  const version = Number(latest?.version || 0) + 1;
  const objectPath = `${input.organizationId}/refunds/${input.refundId}/v${version}.${extension}`;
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
  });
  if (error || !Number.isInteger(Number(data))) {
    throw new Error("L'enregistrement immuable des métadonnées du justificatif a échoué.");
  }
  return { version: Number(data), sha256, byteSize: input.bytes.byteLength, mimeType: input.mimeType };
}
