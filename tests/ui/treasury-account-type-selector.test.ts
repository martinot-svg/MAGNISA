import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Sélecteur des types de comptes de trésorerie MAGNISA", () => {
  const fields = readFileSync(resolve(process.cwd(), "src/components/financial-account-creation-fields.tsx"), "utf8");
  const styles = readFileSync(resolve(process.cwd(), "src/components/financial-account-creation-fields.module.css"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "src/app/(app)/tresorerie/page.tsx"), "utf8");
  const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/20261209100000_treasury_other_account_type.sql"), "utf8");

  it("présente les six catégories dans une grille 2 × 3", () => {
    for (const value of ["bank", "microfinance", "cash", "mobile_money", "cheque_clearing", "other"]) {
      expect(fields).toContain('value: "' + value + '"');
      expect(fields).toContain('name === "' + value + '"');
    }
    expect(styles).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(styles).toContain("grid-template-rows: repeat(3");
  });

  it("reprend le dégradé SVG officiel et conserve la position des cartes sélectionnées", () => {
    for (const token of ["var(--mg-logo-cyan)", "var(--mg-logo-blue)", "var(--mg-logo-indigo)", "var(--mg-logo-violet)", "var(--mg-logo-magenta)"]) {
      expect(fields).toContain(token);
    }
    expect(fields).toContain("<linearGradient");
    expect(styles).toContain("inset 0 0 0 1px var(--mg-border-focus)");
    expect(styles).not.toContain("transform:");
  });

  it("conserve le traitement bancaire et rend microfinance et autre compte créables", () => {
    expect(fields).toContain('type === "microfinance" ? "bank" : type');
    expect(page).toContain('"cheque_clearing", "other"');
    expect(page).toContain('rpc("create_financial_account_detailed"');
    expect(page).toContain('a.type==="other"');
    const dashboard = readFileSync(resolve(process.cwd(), "src/app/(app)/dashboard/page.tsx"), "utf8");
    expect(dashboard).toMatch(/\["bank",\s*"cash",\s*"mobile_money",\s*"cheque_clearing",\s*"other"\]/);
    expect(migration).toContain("'cheque_clearing','other'");
    expect(migration).toContain("financial_accounts_type_check");
    expect(migration).toContain("CREATE OR REPLACE FUNCTION public.create_financial_account_detailed");
  });

  it("maintient les contrôles de devise MGA pour Mobile Money", () => {
    expect(fields).toContain('name="currency" value="MGA"');
    expect(page).toContain('type==="mobile_money" && currency!=="MGA"');
    expect(migration).toContain("p_type='mobile_money' AND v_currency<>'MGA'");
  });
});
