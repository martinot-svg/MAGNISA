import { createHmac, timingSafeEqual } from "node:crypto";
import qrcode from "qrcode-generator";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_PATTERN = /^r1\.([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/i;

function signatureForReceipt(receiptId: string, secret: string): string {
  return createHmac("sha256", secret)
    .update("magnisa:customer-payment-receipt-verification:v1:" + receiptId.toLowerCase())
    .digest("base64url");
}

/** Stable, signed verification token; it contains no customer or payment data. */
export function createPermanentReceiptVerificationToken(receiptId: string, secret: string): string {
  if (!UUID_PATTERN.test(receiptId)) throw new Error("Identifiant de reçu invalide");
  if (!secret || secret.length < 32) throw new Error("Clé de signature de reçu invalide");
  return "r1." + receiptId.toLowerCase() + "." + signatureForReceipt(receiptId, secret);
}

/** Returns the signed receipt ID only after constant-time signature verification. */
export function verifyPermanentReceiptVerificationToken(token: string, secret: string): string | null {
  const match = TOKEN_PATTERN.exec(token);
  if (!match || !secret || secret.length < 32) return null;
  const receiptId = match[1].toLowerCase();
  const supplied = Buffer.from(match[2]);
  const expected = Buffer.from(signatureForReceipt(receiptId, secret));
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? receiptId : null;
}

export function createPermanentReceiptVerificationUrl(origin: string, receiptId: string, secret: string): string {
  const url = new URL("/api/receipts/verify/" + createPermanentReceiptVerificationToken(receiptId, secret), origin);
  return url.toString();
}

export function createReceiptVerificationQrDataUri(verificationUrl: string): string {
  const qr = qrcode(0, "M");
  qr.addData(verificationUrl, "Byte");
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
  return "data:image/svg+xml;base64," + Buffer.from(svg, "utf8").toString("base64");
}
