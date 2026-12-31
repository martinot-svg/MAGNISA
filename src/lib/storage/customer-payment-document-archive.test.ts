import { describe, expect, it } from "vitest";
import { detectEvidenceMime, safeEvidenceFilename } from "./customer-payment-document-archive";

describe("customer payment document archive validation", () => {
  it("detects PDF, JPEG and PNG from their actual signatures", () => {
    expect(detectEvidenceMime(new TextEncoder().encode("%PDF-1.7 test"))).toBe("application/pdf");
    expect(detectEvidenceMime(new Uint8Array([0xff, 0xd8, 0xff, 0xdb]))).toBe("image/jpeg");
    expect(detectEvidenceMime(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))).toBe("image/png");
  });

  it("rejects unsupported or MIME-spoofed content", () => {
    expect(detectEvidenceMime(new TextEncoder().encode("<html>not a PDF</html>"))).toBeNull();
    expect(detectEvidenceMime(new Uint8Array([0, 1, 2, 3]))).toBeNull();
  });

  it("normalizes unsafe filename characters and bounds the name", () => {
    expect(safeEvidenceFilename("../preuve\\secret.pdf")).toBe(".._preuve_secret.pdf");
    expect(safeEvidenceFilename("x".repeat(220))).toHaveLength(180);
    expect(safeEvidenceFilename("  ")).toBe("justificatif");
  });
});
