import { describe, expect, it } from "vitest";
import { buildMimeMessage } from "./gmail";

function decodeRaw(value: string) {
  return Buffer.from(value, "base64url").toString("utf8");
}

describe("buildMimeMessage attachment headers", () => {
  it("falls back to a safe MIME type when the supplied type contains header controls", () => {
    const raw = decodeRaw(buildMimeMessage({
      from: "sender@example.com",
      to: "client@example.com",
      subject: "Document",
      body: "Bonjour",
      attachments: [{
        data: Buffer.from("payload"),
        filename: "document.txt",
        mimeType: "text/plain\\r\\nBcc: attacker@example.com",
      }],
    }));
    expect(raw).toContain('Content-Type: application/octet-stream; name="document.txt"');
    expect(raw).not.toContain("Bcc: attacker@example.com");
  });

  it("preserves a valid MIME type", () => {
    const raw = decodeRaw(buildMimeMessage({
      from: "sender@example.com",
      to: "client@example.com",
      subject: "Document",
      body: "Bonjour",
      attachments: [{
        data: Buffer.from("payload"),
        filename: "document.pdf",
        mimeType: "application/pdf",
      }],
    }));
    expect(raw).toContain('Content-Type: application/pdf; name="document.pdf"');
  });
});
