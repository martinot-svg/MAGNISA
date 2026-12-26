import { describe, expect, it } from "vitest";
import { getPaymentReceiptDetailLines, renderPaymentReceiptPdf } from "./payment-receipt";
import { createReceiptVerificationQrDataUri } from "@/lib/receipt-verification";

const pdfPageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;

describe("reçu de paiement 100 × 60 mm", () => {
  it("génère un PDF paysage pour un paiement intégral", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", slogan: "Votre partenaire de confiance", receiptNumber: "REC-2026-00001", date: "21/12/2026",
      currency: "MGA", amount: 100000, remaining: 0, customerName: "Client particulier",
      remitter: "Jean Rakoto", method: "cash",
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(500);
    expect(pdfPageCount(pdf)).toBe(1);
  });

  it("génère un reçu B2B avec identification et solde partiel", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00002", date: "2026-12-21",
      currency: "MGA", amount: 100000, remaining: 50000, customerName: "Entreprise cliente SARL",
      customerTaxId: "2000012345", customerStatId: "12345-6-2025-1", customerIsBusiness: true,
      remitter: "Jean Rakoto", invoiceNumber: "FA-2026-015", method: "bank_transfer",
      paymentDetails: { client_bank_account: "BOA · 000123", company_bank_account: "BNI · 000456", bank_reference: "VIR-2026-0015" },
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(500);
    expect(pdfPageCount(pdf)).toBe(1);
  });

  it("génère une seule page lorsque la CIN facultative est absente", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00004", date: "2026-12-21",
      currency: "MGA", amount: 25000, remaining: 0, customerName: "Client",
      remitter: "Jean Rakoto", remitterCin: "123456789012", method: "cash", paymentDetails: {},
    });
    expect(pdfPageCount(pdf)).toBe(1);
  });

  it("génère une seule page lorsque la CIN est renseignée", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00005", date: "2026-12-21",
      currency: "MGA", amount: 25000, remaining: 0, customerName: "Client",
      remitter: "Jean Rakoto", method: "cash", paymentDetails: { remitter_cin: "123456789012" },
    });
    expect(pdfPageCount(pdf)).toBe(1);
  });
  it("génère un reçu Mobile Money avec opérateur et numéros des deux parties", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00003", date: "2026-12-21",
      currency: "MGA", amount: 25000, remaining: 0, customerName: "Client",
      remitter: "Jean Rakoto", method: "mobile_money", externalReference: "TX-2026-001",
      paymentDetails: { mobile_operator: "mvola", mobile_sender: "+261340000000", mobile_destination: "+261320000000" },
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(500);
    expect(pdfPageCount(pdf)).toBe(1);
  });
});

describe("références de paiement affichées sur le reçu", () => {
  it("affiche la référence d'opération transmise par la route PDF", () => {
    expect(getPaymentReceiptDetailLines(
      { mobile_operator: "mvola", mobile_sender: "+261340000000" },
      "TX-2026-001",
    )).toEqual([
      "Opérateur : mvola",
      "Expéditeur : +261340000000",
      "Référence opération : TX-2026-001",
    ]);
  });

  it("ignore une référence d'opération vide et conserve les détails renseignés", () => {
    expect(getPaymentReceiptDetailLines(
      { bank_reference: "VIR-2026-0015", other_payment_details: "" },
      "   ",
    )).toEqual(["Réf. bancaire : VIR-2026-0015"]);
  });
});

describe("QR de vérification du reçu", () => {
  it("produit un QR SVG local pour l’URL de vérification", () => {
    const url = "https://magnisa.example/api/receipts/verify/r1.00000000-0000-4000-8000-000000000000.signature";
    const dataUri = createReceiptVerificationQrDataUri(url);
    expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("<path");
  });

  it("génère un PDF d’une page avec le QR intégré", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00008", date: "26/12/2026",
      currency: "MGA", amount: 25000, remaining: 0, customerName: "Client",
      remitter: "Remettant", method: "cash",
      verificationUrl: "https://magnisa.example/api/receipts/verify/r1.00000000-0000-4000-8000-000000000000.signature",
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfPageCount(pdf)).toBe(1);
  });
});

describe("conformité du contenu du reçu", () => {
  it("génère un PDF pour un reçu partiel avec solde et branding facultatif", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", slogan: "Votre partenaire de confiance",
      receiptNumber: "REC-2026-00006", date: "24/12/2026",
      currency: "MGA", amount: 60000, remaining: 40000,
      customerName: "Client", remitter: "Remettant", method: "cash",
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfPageCount(pdf)).toBe(1);
  });

  it("génère un reçu sans slogan ni CIN lorsque ces données sont absentes", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00007", date: "24/12/2026",
      currency: "MGA", amount: 100000, remaining: 0,
      customerName: "Client", remitter: "Remettant", method: "cash",
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfPageCount(pdf)).toBe(1);
  });
});
