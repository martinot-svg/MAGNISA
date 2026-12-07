import { describe, expect, it } from "vitest";
import { buildTreasuryForecastProjection } from "../src/lib/treasury/forecast-projection";

describe("treasury forecast projection", () => {
  it("projects dated inflows and outflows without mixing currencies", () => {
    const result = buildTreasuryForecastProjection({
      asOfDate: "2026-12-01",
      openingBalance: 100000,
      currency: "MGA",
      receivables: [{ due_date: "2026-12-05", amount: 50000, reference: "INV-1" }],
      supplierPayables: [{ due_date: "2026-12-06", amount: 20000, reference: "SUP-1" }],
      loanInstallments: [{ due_date: "2026-12-06", amount: 10000, reference: "LOAN-1" }],
    });
    expect(result.days).toHaveLength(2);
    expect(result.days[0].closingBalance).toBe(150000);
    expect(result.days[1].closingBalance).toBe(120000);
    expect(result.closingBalance).toBe(120000);
    expect(result.currency).toBe("MGA");
  });

  it("moves overdue items to the as-of date and flags them", () => {
    const result = buildTreasuryForecastProjection({
      asOfDate: "2026-12-10",
      openingBalance: 20000,
      currency: "MGA",
      receivables: [{ due_date: "2026-12-01", amount: 10000 }],
      supplierPayables: [],
      loanInstallments: [],
    });
    expect(result.days[0]).toMatchObject({ date: "2026-12-10", overdueItems: 1, closingBalance: 30000 });
    expect(result.overdueCount).toBe(1);
  });

  it("excludes undated invoices and unscheduled payroll from the balance curve", () => {
    const result = buildTreasuryForecastProjection({
      asOfDate: "2026-12-01",
      openingBalance: 1000,
      currency: "MGA",
      receivables: [{ due_date: null, amount: 5000 }],
      supplierPayables: [],
      loanInstallments: [],
      unscheduled: [{ amount: 2000 }],
    });
    expect(result.days).toHaveLength(0);
    expect(result.closingBalance).toBe(1000);
    expect(result.unscheduledCount).toBe(2);
    expect(result.unscheduledAmount).toBe(7000);
  });

  it("rejects impossible reference dates", () => {
    expect(() => buildTreasuryForecastProjection({
      asOfDate: "2026-02-30", openingBalance: 0, currency: "MGA",
      receivables: [], supplierPayables: [], loanInstallments: [],
    })).toThrow(/Date de référence/);
  });

  it("ignores invalid negative or non-finite amounts", () => {
    const result = buildTreasuryForecastProjection({
      asOfDate: "2026-12-01",
      openingBalance: 1000,
      currency: "MGA",
      receivables: [{ due_date: "2026-12-02", amount: -100 }, { due_date: "2026-12-03", amount: Number.NaN }],
      supplierPayables: [],
      loanInstallments: [],
    });
    expect(result.days).toHaveLength(0);
    expect(result.closingBalance).toBe(1000);
  });
});
