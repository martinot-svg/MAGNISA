import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync(resolve(process.cwd(), "src/app/(app)/dashboard/page.tsx"), "utf8");
const loading = readFileSync(resolve(process.cwd(), "src/app/(app)/dashboard/loading.tsx"), "utf8");
const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261216140000_dashboard_monthly_sql_aggregation.sql"), "utf8");

describe("dashboard first-response performance contract", () => {
  it("runs organization currency and dashboard metrics reads concurrently", () => {
    expect(dashboard).toMatch(/const \[\{ data: org \}, \{ data: metrics, error: metricsError \}, \{ data: accountsData, error: accountsError \} \] = await Promise\.all\(\[/);
    expect(dashboard).toMatch(/supabase\.rpc\("dashboard_metrics",\s*\{\s*p_org:\s*organizationId\s*\}\)/);
    expect(dashboard).toContain("async function DashboardCommercialPanel()");
    expect(dashboard).toContain("async function DashboardTreasuryPanel()");
    expect(dashboard).toContain("async function DashboardCommitmentsPanel()");
  });

  it("keeps all dashboard reads tenant-scoped", () => {
    const tenantScopedReads = dashboard.match(/\.eq\(\s*"organization_id"\s*,\s*organizationId\s*\)/g) ?? [];
    expect(tenantScopedReads.length).toBeGreaterThanOrEqual(8);
  });

  it("uses SQL-aggregated monthly series instead of separate monthly table reads", () => {
    expect(dashboard).toContain("Array.isArray(m.months)");
    expect(dashboard).not.toContain("invoicesData");
    expect(dashboard).not.toContain("paymentsData");
    expect(dashboard).not.toContain("expensesData");
  });

  it("aggregates twelve months in SQL and preserves tenant permissions", () => {
    expect(sql).toContain("generate_series");
    expect(sql).toContain("organization_id = p_org");
    expect(sql).toContain("public.assert_org_access(p_org)");
    expect(sql).toContain("public.has_org_permission(p_org, 'billing.view')");
    expect(sql).toContain("public.has_org_permission(p_org, 'treasury.view')");
    expect(sql).toContain("'months', v_months");
    expect(sql).toContain("grant execute on function public.dashboard_metrics(uuid) to authenticated");
  });

  it("provides an accessible progressive skeleton with reduced-motion support", () => {
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain("prefers-reduced-motion:reduce");
    expect(loading).toContain("magnisa-dashboard-kpis");
    expect(loading).toContain("magnisa-dashboard-charts");
    expect(loading).toContain("@media(max-width:750px)");
  });
});
