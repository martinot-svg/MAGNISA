import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Personal space card navigation", () => {
  const page = readFileSync("src/app/espace-personnel/page.tsx", "utf8");
  const navigation = readFileSync("src/components/personal-space-navigation.tsx", "utf8");
  const styles = readFileSync("src/components/personal-space-navigation.module.css", "utf8");
  const detailRoutes = [
    "src/app/espace-personnel/identite/page.tsx",
    "src/app/espace-personnel/entreprises/page.tsx",
    "src/app/espace-personnel/invitations/page.tsx",
    "src/app/espace-personnel/historique-invitations/page.tsx",
  ];

  it("exposes exactly six direct navigation cards and excludes personal settings", () => {
    const ids = ["identity", "companies", "access", "invitations", "history", "wallet"];
    for (const id of ids) expect(navigation).toContain('id: "' + id + '"');
    expect((navigation.match(/id: "(?:identity|companies|access|invitations|history|wallet)"/g) || [])).toHaveLength(6);
    expect(navigation).not.toContain('id: "settings"');
    expect(navigation).not.toContain('title: "Paramètres"');
    expect(navigation).not.toContain('href: "/espace-personnel/parametres"');
    expect(navigation).toContain('href: "/espace-personnel/identite"');
    expect(navigation).toContain('href: "/espace-personnel/entreprises"');
    expect(navigation).toContain('href: "/choisir-organisation"');
    expect(navigation).toContain('href: "/espace-personnel/invitations"');
    expect(navigation).toContain('href: "/espace-personnel/historique-invitations"');
    expect(navigation).toContain('href: "/budget-personnel"');
  });

  it("keeps the account landing page limited to the six-card menu", () => {
    expect(page).toContain("<PersonalSpaceNavigation />");
    expect(page).not.toContain('id="identite"');
    expect(page).not.toContain('id="mes-entreprises"');
    expect(page).not.toContain('id="invitations"');
    expect(page).not.toContain('id="historique-invitations"');
    expect(page).not.toContain('id="parametres-personnels"');
    expect(page).not.toContain("respondToInvitation");
  });

  it("provides dedicated detail routes for the four personal sections", () => {
    for (const route of detailRoutes) {
      const source = readFileSync(route, "utf8");
      expect(source).toContain("PersonalSpaceDetail");
      expect(source).toContain("requireUser");
    }
    expect(readFileSync("src/components/personal-space-detail.tsx", "utf8")).toContain('href="/espace-personnel"');
    expect(readFileSync("src/server/actions/personal-space.ts", "utf8")).toContain("isAtLeast18");
    expect(readFileSync("src/server/actions/personal-space.ts", "utf8")).toContain("respond_to_organization_invitation");
  });

  it("keeps the required responsive grid and semantic theme tokens", () => {
    expect(styles).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(styles).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(styles).toContain("var(--mg-bg-surface)");
    expect(styles).toContain("var(--mg-border-default)");
    expect(styles).toContain("var(--mg-gradient-brand)");
    expect(styles).toContain(":focus-visible");
    expect(styles).toContain("prefers-reduced-motion");
    expect(styles).toContain(".card:active");
    expect(readFileSync("src/app/magnisa-neumorphism.css", "utf8")).toContain(".mg-app .mg-category-card:active");
  });

  it("renders all six account icons as one solid token-driven gradient family", () => {
    expect(navigation).toContain('viewBox="0 0 24 24"');
    expect(navigation).toContain('stopColor="var(--mg-logo-cyan)"');
    expect(navigation).toContain('stopColor="var(--mg-logo-blue)"');
    expect(navigation).toContain('stopColor="var(--mg-logo-indigo)"');
    expect(navigation).toContain('stopColor="var(--mg-logo-violet)"');
    expect(navigation).toContain('stopColor="var(--mg-logo-magenta)"');
    expect(navigation).toContain('{name === "wallet"');
    expect(navigation).not.toContain('stroke={surface}');
    expect(navigation).not.toContain('strokeWidth="0.72"');
    expect(navigation).not.toContain('budget-personnel.svg');
    expect(navigation).not.toContain('stopColor="#08d4ff"');
    expect(styles).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(styles).toContain("grid-column: 1 / -1");
    expect(styles).toContain("hyphens: auto");
    expect(styles).toContain("var(--mg-border-default)");
  });
  it("links profile editing to an account-only route outside organization selection", () => {
    const identity = readFileSync("src/app/espace-personnel/identite/page.tsx", "utf8");
    const edit = readFileSync("src/app/espace-personnel/identite/modifier/page.tsx", "utf8");
    const action = readFileSync("src/server/actions/personal-profile.ts", "utf8");
    expect(identity).toContain('href="/espace-personnel/identite/modifier"');
    expect(edit).toContain("requireUser");
    expect(edit).toContain("savePersonalIdentity");
    expect(action).toContain("claim_magnisa_identity");
    expect(action).toContain("claim_magnisa_identity_with_location");
  });
  it("shows immediate pending feedback and blocks duplicate account form submissions", () => {
    const pendingButton = readFileSync("src/components/pending-submit-button.tsx", "utf8");
    expect(pendingButton).toContain("useFormStatus");
    expect(pendingButton).toContain("disabled={disabled || pending}");
    expect(pendingButton).toContain("aria-busy={pending}");
    for (const route of [
      "src/app/espace-personnel/entreprises/page.tsx",
      "src/app/espace-personnel/invitations/page.tsx",
      "src/app/choisir-organisation/page.tsx",
      "src/app/budget-personnel/page.tsx",
    ]) {
      expect(readFileSync(route, "utf8")).toContain("<PendingSubmitButton");
    }
  });
});
