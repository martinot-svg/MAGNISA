import { describe, expect, it } from "vitest";
import {
  applyBankStatementLineCorrections,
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

  it("rejects partially populated running balances before upload", () => {
    const parsed = parseBankStatementCsv("date;amount;balance\\n2026-12-01;100,00;1.100,00\\n2026-12-02;-50,00;");
    expect(() => validateBankStatementBalances(parsed.lines, 1000, 1050)).toThrow(/toutes les lignes ou aucune/);
  });

  it("rejects inconsistent row widths and ambiguous three-decimal zero amounts", () => {
    expect(() => parseBankStatementAmount("0,005")).toThrow();
    expect(() => parseBankStatementCsv("date;amount;description\n2026-12-01;10")).toThrow(/colonnes incohérent/);
  });

  it("validates descending bank statement exports without assuming row order", () => {
    const parsed = parseBankStatementCsv("date;amount;balance\n2026-12-02;-50,00;1.050,00\n2026-12-01;100,00;1.100,00");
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


describe("bank statement review corrections", () => {
  const period = { start: "2026-12-01", end: "2026-12-31" };
  const source = parseBankStatementCsv(
    "date;amount;description;reference;balance\n2026-12-06;100,00;Virement initial;REF-1;1.100,00",
    period,
  ).lines;

  it("applies explicit edits while retaining source values and field-level provenance", () => {
    const reviewed = [{
      line_number: 1,
      transaction_date: "2026-12-07",
      value_date: null,
      description: "Virement corrigé",
      reference: "REF-2",
      amount: 125.5,
      running_balance: 1125.5,
      external_id: null,
    }];
    const result = applyBankStatementLineCorrections(source, JSON.stringify(reviewed), period, "2026-12-06T12:00:00.000Z");
    expect(result[0]).toMatchObject({
      transaction_date: "2026-12-07",
      description: "Virement corrigé",
      amount: 125.5,
      raw_data: {
        date: "2026-12-06",
        amount: "100,00",
        __magnisa_review: {
          reviewed_at: "2026-12-06T12:00:00.000Z",
          corrections: {
            transaction_date: { source: "2026-12-06", corrected: "2026-12-07" },
            description: { source: "Virement initial", corrected: "Virement corrigé" },
            amount: { source: 100, corrected: 125.5 },
          },
        },
      },
    });
  });

  it("rejects invalid line numbers, duplicate patches and unknown correction fields", () => {
    const valid = {
      line_number: 1, transaction_date: "2026-12-06", value_date: null,
      description: "Virement initial", reference: "REF-1", amount: 100,
      running_balance: 1100, external_id: null,
    };
    expect(() => applyBankStatementLineCorrections(source, JSON.stringify([{ ...valid, line_number: 2 }]), period)).toThrow(/numéro de ligne corrigée/);
    expect(() => applyBankStatementLineCorrections(source, JSON.stringify([{ line_number: 1 }, { line_number: 1 }]), period)).toThrow(/plusieurs fois/);
    expect(applyBankStatementLineCorrections(source, "[]", period)).toEqual(source);
    expect(() => applyBankStatementLineCorrections(source, JSON.stringify([{ ...valid, is_admin: true }]), period)).toThrow(/champs de correction non autorisés/);
  });

  it("rejects invalid amounts and operation dates outside the statement period", () => {
    const valid = {
      line_number: 1, transaction_date: "2026-12-06", value_date: null,
      description: "Virement initial", reference: "REF-1", amount: 100,
      running_balance: 1100, external_id: null,
    };
    expect(() => applyBankStatementLineCorrections(source, JSON.stringify([{ ...valid, amount: 0 }]), period)).toThrow(/montant corrigé/);
    expect(() => applyBankStatementLineCorrections(source, JSON.stringify([{ ...valid, transaction_date: "2027-01-01" }]), period)).toThrow(/hors de la période/);
  });
});
