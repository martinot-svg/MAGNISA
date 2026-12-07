import { describe, expect, it } from "vitest";
import { parseBankStatementExtractedText } from "../src/lib/treasury/bank-statement-document";

describe("bank statement PDF/OCR text extraction", () => {
  it("converts French bank operation rows into the reviewed statement format", () => {
    const result = parseBankStatementExtractedText([
      "Date Libellé Montant",
      "01/12/2026 Virement client 1 250,00",
      "02/12/2026 Paiement fournisseur -340,50",
    ].join("\n"));
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      transaction_date: "2026-12-01",
      description: "Virement client",
      amount: 1250,
    });
    expect(result.lines[1]).toMatchObject({
      transaction_date: "2026-12-02",
      description: "Paiement fournisseur",
      amount: -340.5,
    });
  });

  it("rejects documents where no dated financial operation can be identified", () => {
    expect(() => parseBankStatementExtractedText("Relevé bancaire sans opération lisible"))
      .toThrow(/Aucune opération bancaire exploitable/);
  });
});
