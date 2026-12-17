import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("progressive customer and supplier modules", () => {
  it.each([
    ["clients", "src/app/(app)/clients/page.tsx"],
    ["suppliers", "src/app/(app)/fournisseurs/page.tsx"],
  ])("%s exposes a synchronous shell before async workspace data", (_name, path) => {
    const source = readFileSync(path, "utf8");
    expect(source).toContain('import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary"');
    expect(source).toMatch(/export default function[\s\S]*?<ProgressiveModuleBoundary[\s\S]*?<\w+Workspace/);
    expect(source).toMatch(/async function \w+Workspace/);
  });

  it("uses an accessible skeleton while the module is pending", () => {
    const source = readFileSync("src/components/progressive-module-boundary.tsx", "utf8");
    expect(source).toContain('aria-busy="true"');
    expect(source).toContain('role="status"');
    expect(source).toContain("<Suspense");
    expect(source).toContain("module-loading-table-row");
  });
});
