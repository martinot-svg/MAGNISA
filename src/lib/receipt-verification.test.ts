import { describe, expect, it } from "vitest";
import {
  createPermanentReceiptVerificationToken,
  createPermanentReceiptVerificationUrl,
  verifyPermanentReceiptVerificationToken,
} from "./receipt-verification";

const receiptId = "00000000-0000-4000-8000-000000000000";
const secret = "test-only-receipt-verification-secret-with-more-than-32-chars";

describe("vérification permanente des reçus", () => {
  it("signe un identifiant sans inclure de donnée client", () => {
    const token = createPermanentReceiptVerificationToken(receiptId, secret);
    expect(token.startsWith("r1.")).toBe(true);
    expect(token.split(".")).toHaveLength(3);
    expect(verifyPermanentReceiptVerificationToken(token, secret)).toBe(receiptId);
    expect(token).not.toContain("Client");
  });

  it("refuse un jeton modifié ou signé avec une autre clé", () => {
    const token = createPermanentReceiptVerificationToken(receiptId, secret);
    const tampered = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
    expect(verifyPermanentReceiptVerificationToken(tampered, secret)).toBeNull();
    expect(verifyPermanentReceiptVerificationToken(token, secret + "-other")).toBeNull();
  });

  it("refuse les identifiants et secrets invalides", () => {
    expect(() => createPermanentReceiptVerificationToken("not-a-uuid", secret)).toThrow();
    expect(() => createPermanentReceiptVerificationToken(receiptId, "short")).toThrow();
    expect(verifyPermanentReceiptVerificationToken("invalid", secret)).toBeNull();
  });

  it("construit une URL HTTPS de vérification sans données personnelles", () => {
    const previous = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://magnisa.example";
    try {
      const url = createPermanentReceiptVerificationUrl("https://request-origin.example", receiptId, secret);
      expect(new URL(url).origin).toBe("https://magnisa.example");
      expect(new URL(url).pathname).toContain("/api/receipts/verify/r1.");
      expect(url).not.toContain("@");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = previous;
    }
  });

  it("privilégie l'origine canonique configurée plutôt que l'hôte de la requête", () => {
    const previous = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://app.magnisa.example/sous-chemin";
    try {
      const url = createPermanentReceiptVerificationUrl("https://host-injecte.example", receiptId, secret);
      expect(new URL(url).origin).toBe("https://app.magnisa.example");
      expect(url).not.toContain("host-injecte");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = previous;
    }
  });
});
