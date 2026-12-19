import { describe, expect, it } from "vitest";
import { calculateCommercialDocumentTotals } from "./commercial-document-totals";

const input = { subtotal: 18_000, discountTotal: 2_000, taxTotal: 3_600, total: 21_600 };

describe("commercial document totals by display mode", () => {
  it("uses net HT, not gross subtotal, for HT-only totals and amount in words", () => {
    expect(calculateCommercialDocumentTotals({ ...input, mode: "ht" })).toEqual({
      subtotalHt: 18_000, grossSubtotalHt: 20_000, discountTotal: 2_000, netHt: 18_000, taxTotal: 3_600,
      totalTtc: 21_600, showAmounts: true, amountInWords: 16_000,
    });
  });

  it("preserves both HT and TTC totals when both are displayed", () => {
    const result = calculateCommercialDocumentTotals({ ...input, mode: "both" });
    expect(result.grossSubtotalHt - result.discountTotal).toBe(result.netHt);
    expect(result.netHt + result.taxTotal).toBe(result.totalTtc);
    expect(result.amountInWords).toBe(21_600);
  });

  it("uses the TTC total for TTC-only display", () => {
    expect(calculateCommercialDocumentTotals({ ...input, mode: "ttc" }).amountInWords).toBe(21_600);
  });

  it("keeps invoice amount-in-words value available when numeric totals are hidden", () => {
    const result = calculateCommercialDocumentTotals({ ...input, mode: "none" });
    expect(result.showAmounts).toBe(false);
    expect(result.amountInWords).toBe(21_600);
  });
});
