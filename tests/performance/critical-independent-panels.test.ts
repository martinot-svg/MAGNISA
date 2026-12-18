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


  it("paginates large stock ledgers and preserves exact return quantities", () => {
    const page = readFileSync("src/app/(app)/mouvements-stock/page.tsx", "utf8");
    expect(page).toContain('pageKey="balance_page"');
    expect(page).toContain('pageKey="reservation_page"');
    expect(page).toContain('pageKey="movement_page"');
    expect(page).toContain('pageKey="delivery_page"');
    expect(page).toContain('pageKey="receipt_page"');
    expect(page).toContain('pageKey="return_page"');
    expect(page).toContain('pageKey="transfer_page"');
    expect(page).toContain('pageKey="adjustment_page"');
    expect(page).toContain('pageKey="accounting_event_page"');
    expect(page).toMatch(/from\("stock_movements"\)[\s\S]*?\.eq\("organization_id",organizationId\)[\s\S]*?\.range\(/);
    expect(page).toMatch(/from\("stock_reservations"\)[\s\S]*?\.eq\("organization_id",organizationId\)[\s\S]*?\.range\(/);
    expect(page).toMatch(/from\("sales_delivery_lines"\)[\s\S]*?\.eq\("organization_id",organizationId\)\.in\("delivery_id",deliveryIds\)/);
    expect(page).toMatch(/from\("goods_receipt_lines"\)[\s\S]*?\.eq\("organization_id",organizationId\)\.in\("goods_receipt_id",receiptIds\)/);
    expect(page).toMatch(/from\("stock_return_lines"\)[\s\S]*?\.eq\("organization_id",organizationId\)\.in\("return_id",returnIds\)/);
    expect(page).toMatch(/stock_returns!inner\(return_type,status\)[\s\S]*?\.eq\("stock_returns.status","posted"\)/);
    expect(page).toMatch(/from\("stock_transfer_lines"\)[\s\S]*?\.eq\("organization_id",organizationId\)\.in\("transfer_id",ids\)/);
    expect(page).toMatch(/from\("stock_adjustment_lines"\)[\s\S]*?\.eq\("organization_id",organizationId\)\.in\("adjustment_id",ids\)/);
  });

  it("streams Dashboard commercial, treasury and commitment indicators independently", () => {
    const page = readFileSync("src/app/(app)/dashboard/page.tsx", "utf8");
    const view = readFileSync("src/components/dashboard-view.tsx", "utf8");
    expect(page).toContain("<DashboardCommercialPanel");
    expect(page).toContain("<DashboardTreasuryPanel");
    expect(page).toContain("<DashboardCommitmentsPanel");
    expect(page.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(3);
    expect(page).toContain('scope="commercial"');
    expect(page).toContain('scope="treasury"');
    expect(page).toContain('scope="commitments"');
    expect(page).toContain('hasPermission(ctx, "billing.view")');
    expect(page).toContain('hasPermission(ctx, "sales.view")');
    expect(page).toContain('hasPermission(ctx, "treasury.view")');
    expect(page).toContain('hasPermission(ctx, "suppliers.view")');
    expect(page).toContain('hasPermission(ctx, "finance.view")');
    expect(view).toContain('scope==="overview"?"":":"+scope');
  });

  it("streams accounting trial balance, integrity controls and journal independently", () => {
    const page = readFileSync("src/app/(app)/comptabilite/page.tsx", "utf8");
    expect(page).toContain("<AccountingTrialBalancePanel");
    expect(page).toContain("<AccountingIntegrityPanel");
    expect(page).toContain("<AccountingJournalPanel");
    expect(page.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(5);
    expect(page).toMatch(/from\("journal_entries"\)[\s\S]*?\.eq\("organization_id", ctx.organizationId\)[\s\S]*?\.range\(/);
    expect(page).toMatch(/from\("pcg2005_journal_integrity"\)[\s\S]*?\.eq\("organization_id", ctx.organizationId\)[\s\S]*?\.range\(/);
    expect(page).toMatch(/from\("pcg2005_trial_balance"\)[\s\S]*?\.eq\("organization_id", ctx.organizationId\)/);
  });

  it("keeps the private stock accounting implementation behind its guarded public entrypoint", () => {
    const migration = readFileSync("supabase/migrations/20261218090000_harden_private_stock_accounting_event.sql", "utf8");
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("public.assert_org_access(p_organization_id)");
    expect(migration).toContain("public.assert_org_permission(p_organization_id, 'accounting.manage')");
    expect(migration).toMatch(/REVOKE EXECUTE ON FUNCTION private\.process_stock_accounting_event[\s\S]*?FROM PUBLIC, anon, authenticated/);
    expect(migration).toContain("has_function_privilege('authenticated', 'private.process_stock_accounting_event(uuid,uuid)', 'EXECUTE')");
  });
});
