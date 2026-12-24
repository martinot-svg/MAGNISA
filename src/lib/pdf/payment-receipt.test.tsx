import { describe, expect, it } from "vitest";
import { renderPaymentReceiptPdf } from "./payment-receipt";

const pdfPageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;

describe("reçu de paiement 100 × 60 mm", () => {
  it("génère un PDF paysage pour un paiement intégral", async () => {
    const pdf = await renderPaymentReceiptPdf({
      company: "MAGNISA", receiptNumber: "REC-2026-00001", date: "2026-12-21",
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
      remitter: "Jean Rakoto", method: "cash", paymentDetails: {},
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
