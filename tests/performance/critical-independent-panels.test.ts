import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("independent critical finance panels", () => {
  it("streams report indicators separately from customer ranking", () => {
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

  it("keeps every panel query scoped to the active organization", () => {
    const source = readFileSync("src/components/critical-progressive-panels.tsx", "utf8");
    expect(source.match(/\.eq\("organization_id", organizationId\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(source).toContain('from("payments")');
    expect(source).toContain('from("invoices")');
    expect(source).toContain('from("financial_accounts")');
  });
});
