import { describe, expect, it } from "vitest";
import {
  groupActiveTreasuryBalancesByCurrency,
  sumActiveTreasuryBalancesForCurrency,
  treasuryAccountCurrency,
} from "../src/lib/treasury/currency-aggregation";

describe("treasury multi-currency aggregation", () => {
  const accounts = [
    { is_active: true, balance: 120000, details: { currency: "MGA" } },
    { is_active: true, balance: 350, details: { currency: "EUR" } },
    { is_active: true, balance: 200, details: { currency: "USD" } },
    { is_active: true, balance: 8000, details: null },
    { is_active: false, balance: 999999, details: { currency: "MGA" } },
    { is_active: true, balance: "not-a-number", details: { currency: "EUR" } },
  ];

  it("groups active account balances separately by ISO currency", () => {
    expect(groupActiveTreasuryBalancesByCurrency(accounts, "MGA")).toEqual([
      ["EUR", 350],
      ["MGA", 128000],
      ["USD", 200],
    ]);
  });

  it("uses only balances in the forecast currency without FX conversion", () => {
    expect(sumActiveTreasuryBalancesForCurrency(accounts, "EUR", "MGA")).toBe(350);
    expect(sumActiveTreasuryBalancesForCurrency(accounts, "MGA", "MGA")).toBe(128000);
    expect(sumActiveTreasuryBalancesForCurrency(accounts, "GBP", "MGA")).toBe(0);
  });

  it("falls back to the organization currency when account currency is absent", () => {
    expect(treasuryAccountCurrency({ details: null }, "MGA")).toBe("MGA");
    expect(treasuryAccountCurrency({ details: { currency: "eur" } }, "MGA")).toBe("EUR");
  });
});
