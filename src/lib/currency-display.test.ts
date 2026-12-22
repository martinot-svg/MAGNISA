import { describe, expect, it } from "vitest";
import {
  buildCurrencyRateMap,
  convertDisplayAmount,
  formatDisplayAmount,
  getCurrencyRateFreshness,
  type OfficialCurrencyRate,
} from "@/lib/currency-display";

const rates: OfficialCurrencyRate[] = [
  {
    base_currency: "EUR", quote_currency: "MGA", rate: 5000,
    rate_date: "2026-12-21", checked_at: "2026-12-22T08:00:00.000Z",
    source_code: "BFM_REFERENCE", source_label: "BFM", source_url: "https://www.banky-foibe.mg/",
  },
  {
    base_currency: "USD", quote_currency: "MGA", rate: 4500,
    rate_date: "2026-12-21", checked_at: "2026-12-22T08:00:00.000Z",
    source_code: "BFM_REFERENCE", source_label: "BFM", source_url: "https://www.banky-foibe.mg/",
  },
];

describe("display currency conversion", () => {
  const map = buildCurrencyRateMap(rates);

  it("converts MGA to EUR without changing the source amount", () => {
    expect(convertDisplayAmount(50000, "MGA", "EUR", map)).toBe(10);
    expect(50000).toBe(50000);
  });

  it("converts between foreign currencies through the MGA reference", () => {
    expect(convertDisplayAmount(10, "EUR", "USD", map)).toBeCloseTo(11.111111, 5);
  });

  it("returns null instead of inventing a rate when one is unavailable", () => {
    expect(convertDisplayAmount(100, "MGA", "EUR", {})).toBeNull();
  });

  it("does not use customs-only rates as a general display conversion fallback", () => {
    const mixed = [...rates, {
      ...rates[0], rate: 5200, source_code: "DOUANES_WEEKLY" as const,
      source_label: "Douanes", source_url: "https://www.douanes.gov.mg/cours-de-change/",
    }];
    expect(buildCurrencyRateMap(mixed).EUR).toBe(5000);
    expect(buildCurrencyRateMap([mixed[2]])).toEqual({});
  });

  it("warns when the official effective date is older than the freshness threshold", () => {
    expect(getCurrencyRateFreshness("2026-12-18", "2026-12-22", 3)).toBe("stale");
    expect(getCurrencyRateFreshness("2026-12-19", "2026-12-22", 3)).toBe("fresh");
    expect(getCurrencyRateFreshness(null, "2026-12-22")).toBe("unknown");
    expect(getCurrencyRateFreshness("2026-02-31", "2026-03-02")).toBe("unknown");
    expect(getCurrencyRateFreshness("2026-12-23", "2026-12-22")).toBe("unknown");
  });

  it("formats display values using the selected currency", () => {
    expect(formatDisplayAmount(1250, "USD", "en-US")).toContain("1,250.00");
  });
});
