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

  it("loads the client directory independently from the create-client form", () => {
    const page = readFileSync("src/app/(app)/clients/page.tsx", "utf8");
    expect(page).toContain("<ClientsDirectoryPanel");
    expect(page).toContain("<Suspense");
    expect(page).toMatch(/from\("customers"\)[\s\S]*?\.eq\("organization_id", organizationId\)/);
  });

  it("loads physical stock counts independently from the article catalog", () => {
    const page = readFileSync("src/app/(app)/articles/page.tsx", "utf8");
    expect(page).toContain("<StockCountPanel");
    expect(page).toContain("<Suspense");
    expect(page).toMatch(/async function StockCountPanel[\s\S]*?from\("stock_on_hand"\)[\s\S]*?\.eq\("organization_id", organizationId\)/);
    expect(page).toContain("Comptages de stock");
  });


  it("loads stock transfers, adjustments and accounting events in separate panels", () => {
    const page = readFileSync("src/app/(app)/mouvements-stock/page.tsx", "utf8");
    expect(page).toContain("<StockTransfersPanel");
    expect(page).toContain("<StockAdjustmentsPanel");
    expect(page).toContain("<StockAccountingEventsPanel");
    expect(page.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(4);
    expect(page).toMatch(/async function StockTransfersPanel[\s\S]*?from\("stock_transfers"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
    expect(page).toMatch(/async function StockAdjustmentsPanel[\s\S]*?from\("stock_adjustments"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
    expect(page).toMatch(/async function StockAccountingEventsPanel[\s\S]*?from\("accounting_event_outbox"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
  });


  it("streams supplier invoice composer separately from supplier debts and reconciliations", () => {
    const page = readFileSync("src/app/(app)/fournisseurs/page.tsx", "utf8");
    expect(page).toContain("<SupplierInvoiceComposerPanel ctx={ctx}");
    expect(page).toContain("<SupplierDebtPanel ctx={ctx}");
    expect(page.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(page).toMatch(/async function SupplierInvoiceComposerPanel[\s\S]*?from\("suppliers"\)[\s\S]*?\.eq\("organization_id",ctx.organizationId\)/);
    expect(page).toMatch(/async function SupplierDebtPanel[\s\S]*?from\("supplier_invoices"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
  });


  it("streams supplier invoice creation separately from supplier debt reads", () => {
    const page = readFileSync("src/app/(app)/fournisseurs/page.tsx", "utf8");
    expect(page).toContain("<SupplierInvoiceComposerPanel ctx={ctx}");
    expect(page).toContain("<SupplierDebtPanel ctx={ctx}");
    expect(page.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(2);
    expect(page).toMatch(/async function SupplierInvoiceComposerPanel[\s\S]*?from\("suppliers"\)[\s\S]*?\.eq\("organization_id",ctx.organizationId\)/);
    expect(page).toMatch(/async function SupplierDebtPanel[\s\S]*?from\("supplier_invoices"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
  });


  it("loads deliveries, receipts and returns independently from stock overview", () => {
    const page = readFileSync("src/app/(app)/mouvements-stock/page.tsx", "utf8");
    expect(page).toContain("<StockDeliveryReturnsPanel");
    expect(page).toContain("async function StockDeliveryReturnsPanel");
    expect(page).toMatch(/async function StockDeliveryReturnsPanel[\s\S]*?from\("sales_deliveries"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
    expect(page).toMatch(/async function StockDeliveryReturnsPanel[\s\S]*?from\("goods_receipts"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
    expect(page).toMatch(/async function StockDeliveryReturnsPanel[\s\S]*?from\("stock_returns"\)[\s\S]*?\.eq\("organization_id",organizationId\)/);
    const workspace = page.slice(0, page.indexOf("async function StockDeliveryReturnsPanel"));
    expect(workspace).not.toContain('from("sales_deliveries")');
    expect(workspace).not.toContain('from("goods_receipts")');
    expect(workspace).not.toContain('from("stock_returns")');
  });

  it("keeps dashboard commercial, treasury and commitments reads in separate tenant-scoped loaders", () => {
    const page = readFileSync("src/app/(app)/dashboard/page.tsx", "utf8");
    expect(page).toContain("loadDashboardCommercialData(supabase, organizationId)");
    expect(page).toContain("loadDashboardTreasuryData(supabase, organizationId)");
    expect(page).toContain("loadDashboardCommitmentData(supabase, organizationId)");
    expect(page).toMatch(/loadDashboardCommercialData[\\s\\S]*?from\("invoices"\)[\\s\\S]*?\.eq\("organization_id", organizationId\)/);
    expect(page).toMatch(/loadDashboardTreasuryData[\\s\\S]*?from\("financial_accounts"\)[\\s\\S]*?\.eq\("organization_id", organizationId\)/);
    expect(page).toMatch(/loadDashboardCommitmentData[\\s\\S]*?from\("supplier_invoices"\)[\\s\\S]*?\.eq\("organization_id", organizationId\)/);
  });

  it("isolates accounting journal, trial balance and integrity reads into independent loaders", () => {
    const page = readFileSync("src/app/(app)/comptabilite/page.tsx", "utf8");
    expect(page).toContain("loadAccountingJournalSummary(supabase, organizationId)");
    expect(page).toContain("loadAccountingTrialBalance(supabase, organizationId)");
    expect(page).toContain("loadAccountingIntegrityControls(supabase, organizationId)");
    expect(page).toMatch(/loadAccountingJournalSummary[\\s\\S]*?from\("journal_entries"\)[\\s\\S]*?\.eq\("organization_id", organizationId\)/);
    expect(page).toMatch(/loadAccountingTrialBalance[\\s\\S]*?from\("pcg2005_trial_balance"\)[\\s\\S]*?\.eq\("organization_id", organizationId\)/);
    expect(page).toMatch(/loadAccountingIntegrityControls[\\s\\S]*?from\("pcg2005_journal_integrity"\)[\\s\\S]*?\.eq\("organization_id", organizationId\)/);
  });

  it("indexes stock return lines to avoid repeated full-array filtering", () => {
    const page = readFileSync("src/app/(app)/mouvements-stock/page.tsx", "utf8");
    expect(page).toContain("const returnedBySource=new Map<string,number>()");
    expect(page).toContain("const returnLinesByReturn=new Map<string,any[]>()");
    expect(page).toContain("returnedBySource.get(\"customer:\"+lineId)");
    expect(page).toContain("returnedBySource.get(\"supplier:\"+lineId)");
    expect(page).toContain("returnLinesByReturn.get(r.id)");
    expect(page).toMatch(/from\("sales_delivery_lines"\)[\\s\\S]*?\.eq\("organization_id",organizationId\)/);
    expect(page).toMatch(/from\("goods_receipt_lines"\)[\\s\\S]*?\.eq\("organization_id",organizationId\)/);
    expect(page).toMatch(/from\("stock_return_lines"\)[\\s\\S]*?\.eq\("organization_id",organizationId\)/);
  });

});
