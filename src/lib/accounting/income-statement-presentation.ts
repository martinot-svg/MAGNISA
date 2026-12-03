export type PcgIncomeStatementKind = "expense" | "income";
export type PcgIncomeStatementSection =
  | "operating_income"
  | "operating_expenses"
  | "financial_income"
  | "financial_expenses"
  | "extraordinary_income"
  | "extraordinary_expenses"
  | "income_tax";

export type PcgIncomeStatementInputLine = {
  code: string;
  label: string;
  kind: PcgIncomeStatementKind;
  balance: number;
};

export type PcgIncomeStatementRow = {
  key: PcgIncomeStatementSection;
  label: string;
  amount: number;
  accounts: PcgIncomeStatementInputLine[];
};

export type PcgIncomeStatementPresentation = {
  rows: PcgIncomeStatementRow[];
  totals: {
    operatingIncome: number;
    operatingExpenses: number;
    operatingResult: number;
    financialIncome: number;
    financialExpenses: number;
    financialResult: number;
    extraordinaryIncome: number;
    extraordinaryExpenses: number;
    extraordinaryResult: number;
    resultBeforeTax: number;
    incomeTax: number;
    netResult: number;
  };
  unmappedAccounts: PcgIncomeStatementInputLine[];
  blockingIssues: string[];
  ready: boolean;
};

const labels: Record<PcgIncomeStatementSection, string> = {
  operating_income: "Produits des activités opérationnelles",
  operating_expenses: "Charges des activités opérationnelles",
  financial_income: "Produits financiers",
  financial_expenses: "Charges financières",
  extraordinary_income: "Produits extraordinaires",
  extraordinary_expenses: "Charges extraordinaires",
  income_tax: "Impôts sur les résultats",
};

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Classifies a PCG 2005 class 6/7 account for the income statement.
 * Unknown codes and account-kind mismatches are deliberately left unmapped.
 */
export function classifyPcgIncomeStatementAccount(
  code: string,
  kind: PcgIncomeStatementKind,
): PcgIncomeStatementSection | null {
  const normalized = code.trim();
  if (!/^[67][0-9]{0,5}$/.test(normalized)) return null;
  const family = Number(normalized.slice(0, 2));

  if (kind === "expense") {
    if (family >= 60 && family <= 65) return "operating_expenses";
    if (family === 68) {
      const detail = Number(normalized[2]);
      if (detail >= 1 && detail <= 5) return "operating_expenses";
      if (detail === 6) return "financial_expenses";
      if (detail === 7) return "extraordinary_expenses";
      return null;
    }
    if (family === 66) return "financial_expenses";
    if (family === 67) return "extraordinary_expenses";
    if (family === 69) return "income_tax";
    return null;
  }

  if (family >= 70 && family <= 75 || family === 79) return "operating_income";
  if (family === 78) {
    const detail = Number(normalized[2]);
    if (detail >= 1 && detail <= 5) return "operating_income";
    if (detail === 6) return "financial_income";
    if (detail === 7) return "extraordinary_income";
    return null;
  }
  if (family === 76) return "financial_income";
  if (family === 77) return "extraordinary_income";
  return null;
}

/**
 * Builds a transparent income statement from signed ledger balances.
 * Income balances are expected positive and expense balances positive;
 * contra-revenue accounts such as 709 retain their debit-normal negative sign.
 */
export function buildPcgIncomeStatementPresentation(
  lines: PcgIncomeStatementInputLine[],
): PcgIncomeStatementPresentation {
  const grouped = new Map<PcgIncomeStatementSection, PcgIncomeStatementInputLine[]>();
  const unmappedAccounts: PcgIncomeStatementInputLine[] = [];
  const blockingIssues: string[] = [];

  for (const line of lines) {
    if (!Number.isFinite(line.balance)) {
      blockingIssues.push("Solde non numérique pour le compte " + line.code + ".");
      unmappedAccounts.push(line);
      continue;
    }
    if (Math.abs(line.balance) < 0.005) continue;
    const section = classifyPcgIncomeStatementAccount(line.code, line.kind);
    if (!section) {
      unmappedAccounts.push(line);
      continue;
    }
    const bucket = grouped.get(section) ?? [];
    bucket.push(line);
    grouped.set(section, bucket);
  }

  const sum = (key: PcgIncomeStatementSection) =>
    round((grouped.get(key) ?? []).reduce((total, line) => total + line.balance, 0));

  const operatingIncome = sum("operating_income");
  const operatingExpenses = sum("operating_expenses");
  const financialIncome = sum("financial_income");
  const financialExpenses = sum("financial_expenses");
  const extraordinaryIncome = sum("extraordinary_income");
  const extraordinaryExpenses = sum("extraordinary_expenses");
  const incomeTax = sum("income_tax");
  const operatingResult = round(operatingIncome - operatingExpenses);
  const financialResult = round(financialIncome - financialExpenses);
  const extraordinaryResult = round(extraordinaryIncome - extraordinaryExpenses);
  const resultBeforeTax = round(operatingResult + financialResult + extraordinaryResult);
  const netResult = round(resultBeforeTax - incomeTax);

  const rows = (Object.keys(labels) as PcgIncomeStatementSection[]).map((key) => ({
    key,
    label: labels[key],
    amount: sum(key),
    accounts: (grouped.get(key) ?? []).sort((a, b) => a.code.localeCompare(b.code)),
  }));

  if (unmappedAccounts.length) {
    blockingIssues.push(
      "Comptes de charges ou produits sans présentation PCG déterministe : " +
      unmappedAccounts.map((line) => line.code).join(", ") + ".",
    );
  }

  return {
    rows,
    totals: {
      operatingIncome,
      operatingExpenses,
      operatingResult,
      financialIncome,
      financialExpenses,
      financialResult,
      extraordinaryIncome,
      extraordinaryExpenses,
      extraordinaryResult,
      resultBeforeTax,
      incomeTax,
      netResult,
    },
    unmappedAccounts,
    blockingIssues,
    ready: unmappedAccounts.length === 0 && blockingIssues.length === 0,
  };
}
