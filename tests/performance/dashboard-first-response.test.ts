import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync(resolve(process.cwd(), "src/app/(app)/dashboard/page.tsx"), "utf8");
const loading = readFileSync(resolve(process.cwd(), "src/app/(app)/dashboard/loading.tsx"), "utf8");

describe("dashboard first-response performance contract", () => {
  it("runs organization currency and dashboard metrics reads concurrently", () => {
    expect(dashboard).toContain("const [{data:org},{data:metrics}]=await Promise.all([");
    expect(dashboard).toContain('supabase.rpc("dashboard_metrics",{p_org:organizationId})');
  });

  it("keeps all dashboard reads tenant-scoped", () => {
    expect(dashboard.match(/\.eq\("organization_id",organizationId\)/g)?.length ?? 0).toBeGreaterThanOrEqual(7);
  });

  it("uses SQL-aggregated monthly series instead of separate monthly table reads", () => {
    expect(dashboard).toContain("Array.isArray(m.months)");
    expect(dashboard).not.toContain("invoicesData");
    expect(dashboard).not.toContain("paymentsData");
    expect(dashboard).not.toContain("expensesData");
  });

  it("provides an accessible progressive skeleton with reduced-motion support", () => {
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain("prefers-reduced-motion:reduce");
    expect(loading).toContain("magnisa-dashboard-kpis");
    expect(loading).toContain("magnisa-dashboard-charts");
    expect(loading).toContain("@media(max-width:750px)");
  });
});
