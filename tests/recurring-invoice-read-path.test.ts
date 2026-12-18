import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("invoice page read-path contract", () => {
  it("does not generate recurring invoice drafts while rendering the page", () => {
    const page = readFileSync("src/app/(app)/factures/page.tsx", "utf8");
    expect(page).not.toContain("generate_due_recurring_invoice_drafts");
    expect(page).not.toContain("hasPermission(ctx,\"invoices.create\")");
  });

  it("keeps recurring draft generation in the database scheduler", () => {
    const scheduler = readFileSync(
      "supabase/migrations/20261022120253_recurring_invoice_scheduler.sql",
      "utf8",
    );
    expect(scheduler).toContain("private.generate_all_due_recurring_invoice_drafts()");
    expect(scheduler).toContain("cron.schedule(");
  });
});

describe("progressive navigation contract", () => {
  it("prefetches leaf destinations on pointer hover and keyboard focus", () => {
    const workspace = readFileSync("src/components/app-workspace.tsx", "utf8");
    expect(workspace).toContain("if (expandable) setSelectedPath(path => [...path.slice(0, depth), node]);");
    expect(workspace).toContain("onFocus={() => {\n          if (expandable) setSelectedPath(path => [...path.slice(0, depth), node]);\n          else router.prefetch(node.href);\n        }}");
  });
});
