import { describe, expect, it } from "vitest";
import { isValidPdfBuffer, pdfHttpResponse, sanitizePdfFilename } from "./http-response";

describe("PDF HTTP response contract", () => {
  it("accepts a non-empty PDF with header and EOF marker", () => {
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "latin1");
    expect(isValidPdfBuffer(pdf)).toBe(true);
  });

  it("rejects empty, truncated and non-PDF buffers", () => {
    expect(isValidPdfBuffer(Buffer.alloc(0))).toBe(false);
    expect(isValidPdfBuffer(Buffer.from("not a pdf"))).toBe(false);
    expect(isValidPdfBuffer(Buffer.from("%PDF-1.7 without eof"))).toBe(false);
  });

  it("normalizes filenames before placing them in headers", () => {
    expect(sanitizePdfFilename("../Facture N° 12")).toBe("Facture-N-12.pdf");
    expect(sanitizePdfFilename("")).toBe("document.pdf");
  });

  it("returns private, non-cacheable PDF responses with safe headers", async () => {
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "latin1");
    const response = pdfHttpResponse(pdf, "Facture 12", "attachment");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="Facture-12.pdf"');
    expect(response.headers.get("content-length")).toBe(String(pdf.byteLength));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("returns a controlled 500 response for invalid PDF data", () => {
    const response = pdfHttpResponse(Buffer.from("invalid"), "document");
    expect(response.status).toBe(500);
  });
});
