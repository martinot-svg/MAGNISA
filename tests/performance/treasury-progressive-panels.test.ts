import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const page = readFileSync(resolve(process.cwd(), "src/app/(app)/tresorerie/page.tsx"), "utf8");
const panels = readFileSync(resolve(process.cwd(), "src/components/treasury-progressive-panels.tsx"), "utf8");

describe("UX-01 — streaming indépendant des panneaux Trésorerie", () => {
  it("ne bloque plus le rendu principal sur les lectures secondaires", () => {
    const mainQueries = page.slice(page.indexOf("export default async function Treasury"));
    expect(mainQueries).not.toContain('rpc("get_treasury_forecast"');
    expect(mainQueries).not.toContain('.from("magnisa_account_reconciliation")');
    expect(mainQueries).not.toContain('.from("magnisa_internal_transfers")');
    expect(mainQueries).not.toContain('.from("financial_bank_statements")');
  });

  it("place les panneaux secondaires derrière des frontières Suspense indépendantes", () => {
    expect(page).toContain("<Suspense fallback={<TreasuryPanelSkeleton rows={4} />}");
    expect(page).toContain("<TreasuryTransfersPanel");
    expect(page).toContain("<TreasuryStatementsPanel");
    expect(page).toContain("<TreasuryReconciliationPanel");
    expect(page).toContain("<TreasuryForecastPanel");
    expect(page).toContain("<TreasuryAccountCatalogPanel");
    expect(page).toContain("<Suspense fallback={<TreasuryWorkspaceSkeleton />}");
  });

  it("conserve les contrôles d'organisation et les permissions sur chaque lecture différée", () => {
    expect(panels.match(/requireOrganization\(\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(panels.match(/assertPermission\(ctx, "treasury\.view"\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(panels).toContain('eq("organization_id", ctx.organizationId)');
  });

  it("fournit un état de chargement accessible et progressif", () => {
    expect(panels).toContain('aria-busy="true"');
    expect(panels).toContain('role="status"');
    expect(panels).toContain("mg-skeleton");
    expect(panels).toContain("TreasuryWorkspaceSkeleton");
  });
});
