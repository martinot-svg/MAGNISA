import { NextResponse } from "next/server";

export type PdfDisposition = "inline" | "attachment";

export function sanitizePdfFilename(value: string, fallback = "document"): string {
  const safe = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 120);
  return `${safe || fallback}.pdf`;
}

export function isValidPdfBuffer(value: unknown): value is Buffer {
  if (!Buffer.isBuffer(value) || value.byteLength < 12) return false;
  if (value.subarray(0, 5).toString("latin1") !== "%PDF-") return false;
  const tail = value.subarray(Math.max(0, value.byteLength - 2048)).toString("latin1");
  return tail.includes("%%EOF");
}

export function pdfHttpResponse(
  value: unknown,
  filename: string,
  disposition: PdfDisposition = "inline",
): NextResponse {
  if (!isValidPdfBuffer(value)) {
    return new NextResponse("Le moteur documentaire a produit un PDF vide ou invalide.", {
      status: 500,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const safeFilename = sanitizePdfFilename(filename);
  return new NextResponse(value as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${safeFilename}"`,
      "Content-Length": String(value.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
