import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const modules = [
  ["clients", "src/app/(app)/clients/page.tsx"],
  ["suppliers", "src/app/(app)/fournisseurs/page.tsx"],
  ["expenses", "src/app/(app)/depenses/page.tsx"],
  ["procurement", "src/app/(app)/approvisionnements/page.tsx"],
  ["accounting", "src/app/(app)/comptabilite/page.tsx"],
  ["payments", "src/app/(app)/paiements/page.tsx"],
  ["catalog", "src/app/(app)/articles/page.tsx"],
  ["inventory counts", "src/app/(app)/inventaires/page.tsx"],
  ["stock movements", "src/app/(app)/mouvements-stock/page.tsx"],
  ["projects", "src/app/(app)/projets/page.tsx"],
  ["reports", "src/app/(app)/rapports/page.tsx"],
  ["dashboard", "src/app/(app)/dashboard/page.tsx"],
  ["analysis", "src/app/(app)/analyse/page.tsx"],
  ["budget", "src/app/(app)/budget/page.tsx"],
  ["orders", "src/app/(app)/commandes/page.tsx"],
  ["services", "src/app/(app)/services/page.tsx"],
  ["prospects", "src/app/(app)/prospects/page.tsx"],
  ["reservations", "src/app/(app)/reservations/page.tsx"],
] as const;

describe("progressive module shells", () => {
  it.each(modules)("%s exposes a synchronous shell before async workspace data", (_name, path) => {
    const source = readFileSync(path, "utf8");
    expect(source).toContain('import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary"');
    expect(source).toMatch(/export default function[\s\S]*?<ProgressiveModuleBoundary[\s\S]*?<\w+Workspace/);
    expect(source).toMatch(/async function \w+Workspace/);
  });

  it("uses an accessible skeleton while a module is pending", () => {
    const source = readFileSync("src/components/progressive-module-boundary.tsx", "utf8");
    expect(source).toContain('aria-busy="true"');
    expect(source).toContain('role="status"');
    expect(source).toContain("<Suspense");
    expect(source).toContain("module-loading-table-row");
  });
});
