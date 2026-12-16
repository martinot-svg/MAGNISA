import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const loading = readFileSync(resolve(process.cwd(), "src/app/(app)/loading.tsx"), "utf8");
const styles = readFileSync(resolve(process.cwd(), "src/app/magnisa-ds.css"), "utf8");

describe("UX-01 — chargement immédiat des modules", () => {
  it("expose un état de chargement accessible sans attendre les données du module", () => {
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('role="status"');
    expect(loading).toContain("usePathname");
    expect(loading).toContain("module-loading-title");
    expect(loading).toContain('className="module-loading-status"');
    expect(loading).toContain("mg-skeleton");
  });

  it("préserve une structure responsive et respecte la réduction des animations", () => {
    expect(styles).toContain(".module-loading-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))");
    expect(styles).toContain("@media(max-width:760px){.module-loading");
    expect(styles).toContain("@media(prefers-reduced-motion:reduce){.module-loading{animation:none}}");
  });
});
