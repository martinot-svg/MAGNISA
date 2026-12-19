import { describe, expect, it } from "vitest";
import { calculateCommercialLine, unitPriceFromHt } from "./commercial-pricing";

describe("commercial pricing entry modes", () => {
  it("keeps HT input unchanged", () => {
    expect(calculateCommercialLine({ quantity: 1, unitPrice: 120, discountPct: 0, taxRate: 20, priceEntryMode: "ht" }))
      .toEqual({ unitPriceHt: 120, gross: 120, discount: 0, ht: 120, tax: 24, ttc: 144 });
  });

  it("converts TTC input to HT before discount and tax calculations", () => {
    expect(calculateCommercialLine({ quantity: 2, unitPrice: 120, discountPct: 10, taxRate: 20, priceEntryMode: "ttc" }))
      .toEqual({ unitPriceHt: 100, gross: 200, discount: 20, ht: 180, tax: 36, ttc: 216 });
  });

  it("uses each service tax rate, including a zero rate", () => {
    expect(calculateCommercialLine({ quantity: 1, unitPrice: 120, discountPct: 0, taxRate: 0, priceEntryMode: "ttc" }).ht).toBe(120);
  });

  it("converts catalogue HT prices into the configured TTC input representation", () => {
    expect(unitPriceFromHt(100, 20, "ttc")).toBe(120);
    expect(unitPriceFromHt(100, 0, "ttc")).toBe(100);
  });

  it("rejects invalid tax rates instead of silently applying a default", () => {
    expect(() => calculateCommercialLine({ quantity: 1, unitPrice: 100, discountPct: 0, taxRate: 101, priceEntryMode: "ttc" })).toThrow("Taux de taxe invalide.");
  });
});
