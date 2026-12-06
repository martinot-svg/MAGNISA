import { describe, expect, it } from "vitest";
import {
  parseBankStatementAmount,
  parseBankStatementCsv,
  parseBankStatementDate,
  validateBankStatementBalances,
} from "../src/lib/treasury/bank-statement-csv";

describe("bank statement CSV normalization", () => {
  it.each<[string, number]>([
    ["1 234,56", 1234.56],
    ["1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["1234,56", 1234.56],
    ["1234.56", 1234.56],
    ["1,234", 1234],
    ["1.234", 1234],
    ["(1 234,50)", -1234.5],
    ["-250,00", -250],
  ])("parses localized amount %s", (value, expected) => {
    expect(parseBankStatementAmount(value)).toBe(expected);
  });

  it.each(["12,3456", "1,23,45", "1,2.3,4", "12,34.56", "1.23.456,78", "(-10)", "(10", "10)", "abc", ""])("rejects ambiguous or invalid amount %s", (value) => {
    expect(() => parseBankStatementAmount(value)).toThrow();
  });

  it.each<[string, string]>([
    ["2026-12-06", "2026-12-06"],
    ["06/12/2026", "2026-12-06"],
    ["6.12.2026", "2026-12-06"],
  ])("normalizes date %s", (value, expected) => {
    expect(parseBankStatementDate(value)).toBe(expected);
  });

  it.each(["2026-02-30", "31/02/2026", "2026-13-01", "not-a-date"])("rejects invalid calendar date %s", (value) => {
    expect(() => parseBankStatementDate(value)).toThrow();
  });

  it("parses quoted semicolon CSV, accents and optional columns", () => {
    const result = parseBankStatementCsv(
      'Date;Montant;Libellé;Référence;Solde\n06/12/2026;1.234,56;"Virement; client";REF-1;10.234,56',
      { start: "2026-12-01", end: "2026-12-31" },
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({
      transaction_date: "2026-12-06",
      amount: 1234.56,
      description: "Virement; client",
      reference: "REF-1",
      running_balance: 10234.56,
    });
  });

  it("converts separate debit and credit columns into signed movements", () => {
    const result = parseBankStatementCsv("date;debit;credit\n2026-12-01;250,00;\n2026-12-02;;1.000,00");
    expect(result.lines.map((line) => line.amount)).toEqual([-250, 1000]);
  });

  it("validates opening, closing and last running balances before upload", () => {
    const parsed = parseBankStatementCsv("date;amount;balance\n2026-12-01;100,00;1.100,00\n2026-12-02;-50,00;1.050,00");
    expect(validateBankStatementBalances(parsed.lines, 1000, 1050)).toBe(50);
    expect(() => validateBankStatementBalances(parsed.lines, 1000, 1040)).toThrow(/solde de clôture/);
    expect(() => validateBankStatementBalances(parsed.lines, 1001, 1051)).toThrow(/soldes courants des lignes/);
  });

  it("rejects inconsistent row widths and ambiguous three-decimal zero amounts", () => {
    expect(() => parseBankStatementAmount("0,005")).toThrow();
    expect(() => parseBankStatementCsv("date;amount;description\\n2026-12-01;10")).toThrow(/colonnes incohérent/);
  });

  it("validates descending bank statement exports without assuming row order", () => {
    const parsed = parseBankStatementCsv("date;amount;balance\\n2026-12-02;-50,00;1.050,00\\n2026-12-01;100,00;1.100,00");
    expect(validateBankStatementBalances(parsed.lines, 1000, 1050)).toBe(50);
  });

  it("rejects dates outside the statement period and unclosed quotes", () => {
    expect(() => parseBankStatementCsv("date,amount\n2026-11-30,10", {
      start: "2026-12-01", end: "2026-12-31",
    })).toThrow(/hors de la période/);
    expect(() => parseBankStatementCsv('date,amount,description\n2026-12-01,10,"unfinished')).toThrow(/guillemet non fermé/);
    expect(() => parseBankStatementCsv('date,amount\n2026-12-01,10"oops')).toThrow(/Guillemet inattendu/);
  });
});
