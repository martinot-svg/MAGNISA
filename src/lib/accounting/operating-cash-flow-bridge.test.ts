import { describe, expect, it } from "vitest";
import { buildOperatingCashFlowBridge } from "./operating-cash-flow-bridge";

describe("buildOperatingCashFlowBridge", () => {
  it("reconciles profit before tax, non-cash adjustments and working-capital movements", () => {
    const result = buildOperatingCashFlowBridge({
      profitBeforeTax: 1_000,
      nonCashExpenses: 200,
      nonCashIncome: 50,
      workingCapitalMovements: [
        { code: "31", openingBalance: 100, closingBalance: 150, nature: "operating_asset" },
        { code: "411", openingBalance: 300, closingBalance: 250, nature: "operating_asset" },
        { code: "401", openingBalance: 100, closingBalance: 180, nature: "operating_liability" },
      ],
      directOperatingCashFlow: 1_180,
      sourceDataComplete: true,
    });
    expect(result.workingCapitalEffect).toBe(80);
    expect(result.calculatedOperatingCashFlow).toBe(1_230);
    expect(result.reconciliationDifference).toBe(50);
    expect(result.ready).toBe(false);
  });

  it("accepts a zero-difference bridge with complete classified source data", () => {
    const result = buildOperatingCashFlowBridge({
      profitBeforeTax: 1_000,
      nonCashExpenses: 200,
      nonCashIncome: 50,
      workingCapitalMovements: [
        { code: "31", openingBalance: 100, closingBalance: 150, nature: "operating_asset" },
        { code: "411", openingBalance: 300, closingBalance: 250, nature: "operating_asset" },
        { code: "401", openingBalance: 100, closingBalance: 180, nature: "operating_liability" },
      ],
      directOperatingCashFlow: 1_230,
      sourceDataComplete: true,
    });
    expect(result.reconciliationDifference).toBe(0);
    expect(result.ready).toBe(true);
    expect(result.blockingIssues).toHaveLength(0);
  });

  it("blocks unclassified working-capital accounts", () => {
    const result = buildOperatingCashFlowBridge({
      profitBeforeTax: 100, nonCashExpenses: 0, nonCashIncome: 0,
      workingCapitalMovements: [
        { code: "471", openingBalance: 0, closingBalance: 10, nature: null },
      ],
      directOperatingCashFlow: 100, sourceDataComplete: true,
    });
    expect(result.unclassifiedCodes).toEqual(["471"]);
    expect(result.ready).toBe(false);
  });

  it("blocks incomplete source data even if the numerical difference is zero", () => {
    const result = buildOperatingCashFlowBridge({
      profitBeforeTax: 100, nonCashExpenses: 0, nonCashIncome: 0,
      workingCapitalMovements: [], directOperatingCashFlow: 100, sourceDataComplete: false,
    });
    expect(result.ready).toBe(false);
    expect(result.blockingIssues).toContain("Les données sources du rapprochement indirect ne sont pas complètes.");
  });

  it("blocks invalid balances and non-finite input amounts", () => {
    const result = buildOperatingCashFlowBridge({
      profitBeforeTax: Number.NaN, nonCashExpenses: 0, nonCashIncome: 0,
      workingCapitalMovements: [
        { code: "411", openingBalance: 0, closingBalance: Number.POSITIVE_INFINITY, nature: "operating_asset" },
      ],
      directOperatingCashFlow: 0, sourceDataComplete: true,
    });
    expect(result.ready).toBe(false);
    expect(result.blockingIssues.length).toBeGreaterThanOrEqual(2);
  });
});
