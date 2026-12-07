import { describe, expect, it } from "vitest";
import { rankBankStatementCandidates } from "../src/lib/treasury/bank-statement-matching";

const candidates = [
  { id: "lower", financial_account_id: "account-1", transaction_date: "2026-12-01", amount: -1250, description: "Paiement fournisseur ABC", reference: "REF-1" },
  { id: "best", financial_account_id: "account-1", transaction_date: "2026-12-01", amount: -1250, description: "Paiement fournisseur ABC", reference: "BANK-REF-1" },
  { id: "wrong-date", financial_account_id: "account-1", transaction_date: "2026-12-02", amount: -1250, description: "Paiement fournisseur ABC", reference: "BANK-REF-1" },
  { id: "wrong-account", financial_account_id: "account-2", transaction_date: "2026-12-01", amount: -1250, description: "Paiement fournisseur ABC", reference: "BANK-REF-1" },
  { id: "wrong-amount", financial_account_id: "account-1", transaction_date: "2026-12-01", amount: -1249, description: "Paiement fournisseur ABC", reference: "BANK-REF-1" },
];

describe("bank statement matching suggestions", () => {
  it("ranks exact safe candidates using reference and description signals", () => {
    const ranked = rankBankStatementCandidates({
      transaction_date: "2026-12-01",
      amount: -1250,
      description: "Paiement fournisseur ABC",
      reference: "BANK-REF-1",
    }, candidates, "account-1");

    expect(ranked.map((item) => item.id)).toEqual(["best", "lower"]);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ranked[0].reasons).toContain("Référence identique");
  });

  it("never proposes a different account, date, or amount", () => {
    const ranked = rankBankStatementCandidates({
      transaction_date: "2026-12-01",
      amount: -1250,
      description: "Paiement fournisseur ABC",
    }, candidates, "account-1");

    expect(ranked.map((item) => item.id)).toEqual(["best", "lower"]);
    expect(ranked[0].score).toBe(ranked[1].score);
  });

  it("returns no suggestion when there is no exact financial match", () => {
    expect(rankBankStatementCandidates({
      transaction_date: "2026-12-01",
      amount: -1250.01,
    }, candidates, "account-1")).toEqual([]);
  });
});
