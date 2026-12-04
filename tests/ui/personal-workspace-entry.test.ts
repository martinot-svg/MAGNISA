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
  const organizationAction = readFileSync("src/server/actions/organization.ts", "utf8");
  const budgetAccess = readFileSync("src/lib/auth/personal-budget-access.ts", "utf8");
  const leaveRoute = readFileSync("src/app/quitter-espace/route.ts", "utf8");
  const budget = readFileSync("src/app/budget-personnel/page.tsx", "utf8");
  const budgetActions = readFileSync("src/server/actions/personal-budget.ts", "utf8");
  const migration = readFileSync("supabase/migrations/20261203100000_personal_budget_and_invitation_history.sql", "utf8");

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
    expect(organizationAction).toContain("cookieStore.delete(PERSONAL_BUDGET_ACCESS_COOKIE)");
    expect(budgetActions).toContain('cookieStore.delete("magnisa_active_org")');
    expect(personal).toContain('name="password" type="password"');
    expect(chooser).toContain('name="password" type="password"');
    expect(companyWizard).toContain('name="password" type="password"');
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
    expect(appShell).toContain("leaveSpace={<form action={returnToPersonalSpaceAction}");
    expect(workspace).toContain('<div className="mg-sidebar-footer">{leaveSpace}{signOut}</div>');
    expect(workspace).toContain("{leaveSpace}");
    expect(appShell).toContain('href: "/choisir-organisation"');
    expect(appShell).toContain('buttonLabel="Quitter cet espace"');
    expect(appShell).toContain("Quitter cet espace");
    expect(appShell).toContain("leaveSpace={<form action={returnToPersonalSpaceAction}");
    expect(appShell).toContain("returnToPersonalSpaceAction");
    expect(leaveRoute).toContain('response.cookies.delete("magnisa_active_org")');
    expect(leaveRoute).toContain("response.cookies.delete(PERSONAL_BUDGET_ACCESS_COOKIE)");
    expect(organizationAction).toContain("signInWithPassword");
    expect(organizationAction).toContain("cookieStore.delete(PERSONAL_BUDGET_ACCESS_COOKIE)");
    expect(workspace).toContain('href="/choisir-organisation">Changer d’entreprise</Link>');
  });

  it("provides a separate owner-scoped personal budget", () => {
    expect(budget).toContain("personal_budget_account_balances");
    expect(budget).toContain("personal_budget_monthly_reports");
    expect(budget).toContain("Objectifs d'épargne");
    expect(budgetActions).toContain("requireUser()");
    expect(budgetActions).toContain("user_id: user.id");
    expect(budgetActions).toContain("requireUnlockedBudget()");
    expect(budgetActions).toContain("unlockPersonalBudgetAction");
    expect(budget).toContain("verifyPersonalBudgetAccessToken");
    expect(budgetAccess).toContain("timingSafeEqual");
    expect(budgetAccess).toContain("getSessionIdFromAccessToken");
    expect(budgetActions).toContain("personal_budget_access_grants");
    expect(migration).toContain("personal_budget_accounts");
    expect(migration).toContain("personal_budget_categories");
    expect(migration).toContain("personal_budget_transactions");
    expect(migration).toContain("personal_budget_goals");
    expect(migration).toContain("personal_budget_access_grants");
    expect(migration).toContain("has_personal_budget_access");
    expect(migration).toContain("using (user_id = (select auth.uid()))");
  });

  it("renders invitation history and records invitation lifecycle changes", () => {
    expect(personal).toContain('from("organization_invitation_history")');
    expect(personal).toContain("Historique des invitations");
    expect(migration).toContain("capture_organization_invitation_history");
    expect(migration).toContain("organization_members_invitation_history");
    expect(migration).toContain("organization_name text not null");
  });
});
