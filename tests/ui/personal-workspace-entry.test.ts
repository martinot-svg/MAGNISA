import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA personal workspace entry", () => {
  const auth = readFileSync("src/server/actions/auth.ts", "utf8");
  const currentOrg = readFileSync("src/lib/current-org.ts", "utf8");
  const personal = readFileSync("src/app/espace-personnel/page.tsx", "utf8");
  const chooser = readFileSync("src/app/choisir-organisation/page.tsx", "utf8");
  const appShell = readFileSync("src/components/app-shell.tsx", "utf8");
  const workspace = readFileSync("src/components/app-workspace.tsx", "utf8");
  const companyAction = readFileSync("src/server/actions/company-onboarding.ts", "utf8");
  const companyWizard = readFileSync("src/components/company-creation-wizard.tsx", "utf8");

  it("sends successful password sign-ins to the personal workspace", () => {
    expect(auth).toContain('redirect("/espace-personnel")');
    expect(auth).not.toContain('redirect("/dashboard");');
  });

  it("requires an explicit company selection even when only one membership exists", () => {
    expect(currentOrg).toContain('redirect("/espace-personnel");');
    expect(currentOrg).not.toContain("const membership = memberships[0]");
    expect(chooser).not.toContain("memberships.length === 1");
  });

  it("renders company memberships as directly selectable cards", () => {
    expect(personal).toContain('select("organization_id,role,status,created_at")');
    expect(personal).toContain("Ouvrir cette entreprise");
    expect(personal).toContain("Créée par moi");
    expect(personal).toContain("Entreprise rejointe");
    expect(personal).toContain('from("company_settings_member_view")');
    expect(personal).toContain("createSignedUrl");
  });

  it("does not auto-select a company immediately after creation", () => {
    expect(companyAction).not.toContain('cookieStore.set("magnisa_active_org"');
    expect(companyAction).toContain('revalidatePath("/espace-personnel")');
    expect(companyWizard).toContain("Retour à mes entreprises");
    expect(companyWizard).toContain("selectOrganizationAction");
  });

  it("keeps invitation acceptance in the personal workspace", () => {
    expect(personal).toContain('redirect("/espace-personnel")');
    expect(personal).toContain('rpc("respond_to_organization_invitation"');
  });

  it("exposes a persistent path back to personal space from company navigation", () => {
    expect(appShell).toContain('href: "/espace-personnel"');
    expect(workspace).toContain('href="/espace-personnel">Mon espace</Link>');
    expect(workspace).toContain('href="/choisir-organisation">Changer d’entreprise</Link>');
  });
});
