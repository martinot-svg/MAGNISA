import { describe, expect, it } from "vitest";
import {
  buildPcgIncomeStatementPresentation,
  classifyPcgIncomeStatementAccount,
} from "./income-statement-presentation";

describe("classifyPcgIncomeStatementAccount", () => {
  it("classifies operating income and expense families", () => {
    expect(classifyPcgIncomeStatementAccount("706", "income")).toBe("operating_income");
    expect(classifyPcgIncomeStatementAccount("709", "income")).toBe("operating_income");
    expect(classifyPcgIncomeStatementAccount("604", "expense")).toBe("operating_expenses");
    expect(classifyPcgIncomeStatementAccount("681", "expense")).toBe("operating_expenses");
    expect(classifyPcgIncomeStatementAccount("781", "income")).toBe("operating_income");
    expect(classifyPcgIncomeStatementAccount("686", "expense")).toBe("financial_expenses");
    expect(classifyPcgIncomeStatementAccount("687", "expense")).toBe("extraordinary_expenses");
    expect(classifyPcgIncomeStatementAccount("786", "income")).toBe("financial_income");
    expect(classifyPcgIncomeStatementAccount("787", "income")).toBe("extraordinary_income");
  });

  it("separates financial, extraordinary and income-tax items", () => {
    expect(classifyPcgIncomeStatementAccount("661", "expense")).toBe("financial_expenses");
    expect(classifyPcgIncomeStatementAccount("761", "income")).toBe("financial_income");
    expect(classifyPcgIncomeStatementAccount("671", "expense")).toBe("extraordinary_expenses");
    expect(classifyPcgIncomeStatementAccount("771", "income")).toBe("extraordinary_income");
    expect(classifyPcgIncomeStatementAccount("695", "expense")).toBe("income_tax");
  });

  it("does not guess when the code or account kind is inconsistent", () => {
    expect(classifyPcgIncomeStatementAccount("706", "expense")).toBeNull();
    expect(classifyPcgIncomeStatementAccount("661", "income")).toBeNull();
    expect(classifyPcgIncomeStatementAccount("411", "income")).toBeNull();
    expect(classifyPcgIncomeStatementAccount("ABC", "income")).toBeNull();
  });
});

describe("buildPcgIncomeStatementPresentation", () => {
  it("calculates operating, financial, extraordinary and net results separately", () => {
    const result = buildPcgIncomeStatementPresentation([
      { code: "706", label: "Prestations", kind: "income", balance: 1_000_000 },
      { code: "709", label: "Rabais", kind: "income", balance: -20_000 },
      { code: "604", label: "Achats", kind: "expense", balance: 250_000 },
      { code: "681", label: "Amortissements", kind: "expense", balance: 50_000 },
      { code: "761", label: "Produits financiers", kind: "income", balance: 10_000 },
      { code: "661", label: "Intérêts", kind: "expense", balance: 15_000 },
      { code: "771", label: "Produit extraordinaire", kind: "income", balance: 5_000 },
      { code: "671", label: "Charge extraordinaire", kind: "expense", balance: 2_000 },
      { code: "695", label: "Impôt bénéfice", kind: "expense", balance: 30_000 },
    ]);

    expect(result.totals).toEqual({
      operatingIncome: 980_000,
      operatingExpenses: 300_000,
      operatingResult: 680_000,
      financialIncome: 10_000,
      financialExpenses: 15_000,
      financialResult: -5_000,
      extraordinaryIncome: 5_000,
      extraordinaryExpenses: 2_000,
      extraordinaryResult: 3_000,
      resultBeforeTax: 678_000,
      incomeTax: 30_000,
      netResult: 648_000,
    });
    expect(result.ready).toBe(true);
  });

  it("blocks unmapped non-zero accounts rather than omitting them from the result", () => {
    const result = buildPcgIncomeStatementPresentation([
      { code: "706", label: "Prestations", kind: "income", balance: 100 },
      { code: "699", label: "Code incompatible avec la nature du compte", kind: "income", balance: 10 },
    ]);
    expect(result.unmappedAccounts.map((line) => line.code)).toEqual(["699"]);
    expect(result.ready).toBe(false);
    expect(result.blockingIssues).toHaveLength(1);
  });

  it("ignores zero balances without creating false blockers", () => {
    const result = buildPcgIncomeStatementPresentation([
      { code: "699", label: "Compte sans mouvement", kind: "income", balance: 0 },
    ]);
    expect(result.ready).toBe(true);
    expect(result.unmappedAccounts).toHaveLength(0);
  });

  it("blocks non-finite values", () => {
    const result = buildPcgIncomeStatementPresentation([
      { code: "706", label: "Prestations", kind: "income", balance: Number.NaN },
    ]);
    expect(result.ready).toBe(false);
    expect(result.unmappedAccounts).toHaveLength(1);
  });
});
