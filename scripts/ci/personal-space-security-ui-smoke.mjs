import { chromium } from "playwright";

const base = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!email || !password) throw new Error("Protected personal-space browser test requires isolated credentials.");

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const errors = [];
try {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 960 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
    page.on("pageerror", error => errors.push(viewport.name + ": " + error.message));
    await page.goto(base + "/login", { waitUntil: "domcontentloaded" });
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
    await page.getByRole("heading", { name: "Mes entreprises" }).waitFor({ timeout: 20000 });
    await page.getByRole("heading", { name: "Historique des invitations" }).waitFor({ timeout: 20000 });

    const openCompanyButton = page.getByRole("button", { name: "Ouvrir cette entreprise" }).first();
    const openCompanyForm = openCompanyButton.locator("xpath=ancestor::form");
    await openCompanyForm.locator('input[name="password"]').fill(password);
    await openCompanyButton.click();
    await page.waitForURL(url => url.pathname === "/dashboard", { timeout: 30000 });
    await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({ timeout: 20000 });

    if (viewport.name === "mobile") {
      await page.getByRole("button", { name: "Ouvrir le menu des modules" }).click();
      await page.getByRole("link", { name: "Changer d’entreprise" }).click();
    } else {
      await page.getByRole("link", { name: "Changer d’entreprise" }).click();
    }
    await page.waitForURL(url => url.pathname === "/choisir-organisation", { timeout: 30000 });
    const switchForm = page.locator('form').filter({ has: page.locator('input[name="organization_id"]') }).first();
    await switchForm.locator('input[name="password"]').fill(password);
    await switchForm.locator("button").click();
    await page.waitForURL(url => url.pathname === "/dashboard", { timeout: 30000 });
    await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({ timeout: 20000 });

    if (viewport.name === "mobile") {
      await page.getByRole("button", { name: "Ouvrir le menu des modules" }).click();
      await page.getByRole("link", { name: "Mon espace" }).click();
      await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
      const reopenButton = page.getByRole("button", { name: "Ouvrir cette entreprise" }).first();
      const reopenForm = reopenButton.locator("xpath=ancestor::form");
      await reopenForm.locator('input[name="password"]').fill(password);
      await reopenButton.click();
      await page.waitForURL(url => url.pathname === "/dashboard", { timeout: 30000 });
      await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({ timeout: 20000 });
      await page.getByRole("button", { name: "Ouvrir le menu des modules" }).click();
      await page.locator(".mg-sidebar-footer").getByRole("button", { name: "Quitter le budget et revenir à Mon espace MAGNISA" }).click();
      await page.getByRole("button", { name: "Retour au compte personnel" }).click();
    } else {
      await page.locator(".mg-topbar-right").getByRole("button", { name: "Quitter le budget et revenir à Mon espace MAGNISA" }).click();
    }
    await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });

    await page.getByRole("link", { name: "Ouvrir mon budget personnel" }).click();
    await page.getByRole("heading", { name: "Confirmer ton identité" }).waitFor({ timeout: 20000 });
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Déverrouiller mon budget" }).click();
    await page.getByRole("heading", { name: "Mon budget personnel" }).waitFor({ timeout: 30000 });

    await page.getByRole("button", { name: "Quitter le budget et revenir à Mon espace MAGNISA" }).click();
    await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
    await page.goto(base + "/budget-personnel", { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Confirmer ton identité" }).waitFor({ timeout: 20000 });
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Déverrouiller mon budget" }).click();
    await page.getByRole("heading", { name: "Mon budget personnel" }).waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Quitter le budget et revenir à Mon espace MAGNISA" }).click();
    await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
    await page.close();
    console.log("PASS " + viewport.name + ": login, password-gated company open/switch, universal exit, budget unlock and relock.");
  }

  if (errors.length) throw new Error("Browser runtime errors: " + errors.join(" | "));
  console.log("PASS protected workspace flows on desktop and mobile.");
} finally {
  await browser.close();
}
