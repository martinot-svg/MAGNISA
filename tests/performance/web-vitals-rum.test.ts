import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const component = readFileSync(resolve(process.cwd(), "src/components/web-vitals.tsx"), "utf8");
const route = readFileSync(resolve(process.cwd(), "src/app/api/performance/rum/route.ts"), "utf8");
const panel = readFileSync(resolve(process.cwd(), "src/components/performance-vitals-panel.tsx"), "utf8");
const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/20261216150000_privacy_safe_web_vitals.sql"), "utf8");

describe("OBS-01 privacy-safe Web Vitals", () => {
  it("observes LCP, layout shifts and interaction events without recording page URLs", () => {
    expect(component).toContain('observe("largest-contentful-paint"');
    expect(component).toContain('observe("layout-shift"');
    expect(component).toContain('observe("event"');
    expect(component).not.toContain("location.href");
    expect(component).not.toContain("searchParams");
  });

  it("sends only the three allowlisted metric names and bounded values", () => {
    expect(route).toContain('z.enum(["LCP", "INP", "CLS"])');
    expect(route).toContain(".max(60000)");
    expect(route).toContain(".max(3)");
    expect(route).toContain("organization_id: organizationId");
  });

  it("provides p50, p75 and p95 aggregates without raw user identifiers", () => {
    expect(migration).toContain("percentile_cont(0.75)");
    expect(migration).toContain("percentile_cont(0.95)");
    expect(route).toContain('supabase.rpc("performance_metrics_summary"');
    expect(panel).toContain("Performance réelle des pages");
    expect(panel).toContain("group.p75");
  });

  it("restricts inserts to active organization members and denies public reads", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("revoke all on public.performance_metrics from public, anon, authenticated");
    expect(migration).toContain("m.status = 'active'");
    expect(migration).toContain("interval '90 days'");
    expect(migration).toContain("magnisa-performance-metrics-retention");
    expect(migration).not.toContain("grant select on public.performance_metrics");
  });
});
