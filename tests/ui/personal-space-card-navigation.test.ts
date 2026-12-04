import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Personal space card navigation", () => {
  const page = readFileSync("src/app/espace-personnel/page.tsx", "utf8");
  const navigation = readFileSync("src/components/personal-space-navigation.tsx", "utf8");
  const styles = readFileSync("src/components/personal-space-navigation.module.css", "utf8");

  it("exposes exactly seven direct navigation cards", () => {
    const ids = ["identity", "companies", "access", "invitations", "history", "wallet", "settings"];
    for (const id of ids) expect(navigation).toContain('id: "' + id + '"');
    expect((navigation.match(/id: "(?:identity|companies|access|invitations|history|wallet|settings)"/g) || [])).toHaveLength(7);
    expect(navigation).toContain("aria-label=");
    expect(navigation).toContain('aria-hidden="true"');
    expect(navigation).toContain('href: "/budget-personnel"');
    expect(navigation).toContain('href: "/choisir-organisation"');
  });

  it("uses existing personal-space routes and section anchors", () => {
    expect(page).toContain("<PersonalSpaceNavigation />");
    expect(page).toContain('id="mes-entreprises"');
    expect(page).toContain('id="invitations"');
    expect(page).toContain('id="historique-invitations"');
    expect(page).toContain('id="parametres-personnels"');
    expect(page).toContain("Aucun réglage personnel de session ou de notification distinct");
    expect(page).toContain('href="#menu-compte-personnel"');
    expect(navigation).toContain('id="menu-compte-personnel"');
  });

  it("keeps the required responsive grid and semantic theme tokens", () => {
    expect(styles).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(styles).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(styles).toContain("var(--mg-bg-surface)");
    expect(styles).toContain("var(--mg-border-default)");
    expect(styles).toContain("var(--mg-gradient-brand)");
    expect(styles).toContain(":focus-visible");
    expect(styles).toContain("prefers-reduced-motion");
  });

  it("keeps every icon as a decorative 24px solid SVG in one family", () => {
    expect(navigation).toContain('viewBox="0 0 24 24"');
    expect(navigation).toContain('width="24" height="24"');
    expect(navigation).toContain("fill={fill}");
    expect(navigation).toContain('"currentColor"');
    expect(navigation).toContain("var(--mg-cyan-400)");
    expect(navigation).toContain("var(--mg-indigo-500)");
    expect(navigation).toContain("var(--mg-violet-500)");
    expect(navigation).toContain("var(--mg-magenta-500)");
    expect(navigation).toContain('href="/images/personal-space/budget-personnel.svg"');
  });
});
