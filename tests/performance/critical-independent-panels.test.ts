import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("critical independent panels", () => {
  it("streams report metrics separately from customer ranking", () => {
    const source = readFileSync("src/app/(app)/rapports/page.tsx", "utf8");
    expect(source.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source).toContain("<ReportMetricsPanel ctx={ctx}");
    expect(source).toContain("<ReportTopCustomersPanel ctx={ctx}");
  });

  it("streams payment composer separately from payment history", () => {
    const source = readFileSync("src/app/(app)/paiements/page.tsx", "utf8");
    expect(source.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source).toContain("<PaymentComposerPanel ctx={ctx}");
    expect(source).toContain("<PaymentHistoryPanel ctx={ctx}");
  });

  it("streams the accounting ledger independently and retains tenant scoping", () => {
    const page = readFileSync("src/app/(app)/comptabilite/page.tsx", "utf8");
    const panels = readFileSync("src/components/critical-progressive-panels.tsx", "utf8");
    expect(page).toContain("<AccountingLedgerPanel ctx={ctx}");
    expect(page).toContain("<Suspense");
    expect(panels).toMatch(/from\("journal_entry_lines"\)[\s\S]*?\.eq\("organization_id", organizationId\)/);
  });

  it("streams historical stock reconstruction independently with explicit organization scope", () => {
    const page = readFileSync("src/app/(app)/mouvements-stock/page.tsx", "utf8");
    const panels = readFileSync("src/components/critical-progressive-panels.tsx", "utf8");
    expect(page).toContain("<HistoricalStockPanel ctx={ctx}");
    expect(page).toContain("<Suspense");
    expect(panels).toMatch(/stock_balance_as_of"[\s\S]*?p_org:\s*organizationId/);
  });

  it("streams expense history separately from its accounting form", () => {
    const source = readFileSync("src/app/(app)/depenses/page.tsx", "utf8");
    expect(source.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source).toContain("<ExpenseComposerPanel ctx={ctx}");
    expect(source).toContain("<ExpenseHistoryPanel ctx={ctx}");
  });

  it("streams procurement orders separately from the purchase order form", () => {
    const source = readFileSync("src/app/(app)/approvisionnements/page.tsx", "utf8");
    expect(source.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source).toContain("<ProcurementComposerPanel ctx={ctx}");
    expect(source).toContain("<ProcurementOrdersPanel ctx={ctx}");
  });

  it("streams project list separately from the project composer", () => {
    const source = readFileSync("src/app/(app)/projets/page.tsx", "utf8");
    expect(source.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source).toContain("<ProjectComposerPanel ctx={ctx}");
    expect(source).toContain("<ProjectsListPanel ctx={ctx}");
  });

  it("streams accounting reconciliations separately from the trial balance", () => {
    const page = readFileSync("src/app/(app)/comptabilite/page.tsx", "utf8");
    const panels = readFileSync("src/components/critical-progressive-panels.tsx", "utf8");
    expect(page).toContain("<AccountingReconciliationPanel ctx={ctx}");
    expect(page.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(panels).toContain('from("magnisa_invoice_reconciliation")');
    expect(panels).toContain('from("magnisa_supplier_reconciliation")');
    expect(panels).toContain('from("magnisa_account_reconciliation")');
  });

  it("keeps payment and report panel reads tenant-scoped", () => {
    const panels = readFileSync("src/components/critical-progressive-panels.tsx", "utf8");
    expect(panels.match(/\.eq\("organization_id", organizationId\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(panels).toContain('from("payments")');
    expect(panels).toContain('from("financial_accounts")');
    expect(panels).toContain('from("invoices")');
  });

  it("streams stock locations independently from the article catalogue", () => {
    const source = readFileSync("src/app/(app)/articles/page.tsx", "utf8");
    expect(source).toContain("<StockLocationsPanel ctx={ctx}");
    expect(source).toContain("<Suspense");
    expect(source).toContain('from("stock_locations")');
    expect(source).toMatch(/from\("stock_locations"\)[\s\S]*?\.eq\("organization_id", ctx\.organizationId\)/);
  });
});
