import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA unified settings hub", () => {
  const hub = readFileSync("src/app/(app)/parametres/configurations/page.tsx", "utf8");
  const companySettings = readFileSync("src/app/(app)/parametres/page.tsx", "utf8");

  it("requires an authenticated organization and settings permission", () => {
    expect(hub).toContain("requireOrganization()");
    expect(hub).toContain('requirePermission(ctx, "settings.manage")');
  });

  it("centralizes links to the existing organization and module settings", () => {
    for (const href of [
      "/parametres",
      "/identite-documents",
      "/modeles-documents",
      "/bibliotheque-documents",
      "/paie/parametres",
      "/paie/veille-reglementaire",
      "/notifications/parametres",
      "/notifications/parametres/contrats",
    ]) {
      expect(hub).toContain(href);
    }
  });

  it("keeps the existing company settings workflow and exposes the central hub", () => {
    expect(companySettings).toContain("saveCompany");
    expect(companySettings).toContain("saveCommercialPricingSettings");
    expect(companySettings).toContain('href="/parametres/configurations"');
  });

  it("distinguishes shared organization settings from module-specific business rules", () => {
    expect(hub).toContain("Les réglages communs sont définis une fois");
    expect(hub).toContain("restent propres à leur domaine");
  });
});
