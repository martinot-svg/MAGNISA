import { chromium } from "playwright";

const base = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!email || !password) throw new Error("Protected personal-space browser test requires isolated credentials.");

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base + "/login", { waitUntil: "domcontentloaded" });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });

  const openCompanyButton = page.getByRole("button", { name: "Ouvrir cette entreprise" }).first();
  const openCompanyForm = openCompanyButton.locator("xpath=ancestor::form");
  await openCompanyForm.locator('input[name="password"]').fill(password);
  await openCompanyButton.click();
  await page.waitForURL(url => url.pathname === "/dashboard" || url.pathname === "/", { timeout: 30000 });
  await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({ timeout: 20000 });

  await page.getByRole("button", { name: "Ouvrir le menu des modules" }).click();
  await page.getByRole("link", { name: "Changer d’entreprise" }).click();
  await page.waitForURL(url => url.pathname === "/choisir-organisation", { timeout: 30000 });
  const switchForm = page.locator('form').filter({ has: page.locator('input[name="organization_id"]') }).first();
  await switchForm.locator('input[name="password"]').fill(password);
  await switchForm.locator("button").click();
  await page.waitForURL(url => url.pathname === "/dashboard" || url.pathname === "/", { timeout: 30000 });
  await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({ timeout: 20000 });

  await page.getByRole("button", { name: "Ouvrir le menu des modules" }).click();
  await page.getByRole("button", { name: "Quitter cet espace" }).click();
  await page.getByRole("button", { name: "Retour au compte personnel" }).click();
  await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
  await page.getByRole("link", { name: "Ouvrir mon budget personnel" }).click();
  await page.getByRole("heading", { name: "Confirmer ton identité" }).waitFor({ timeout: 20000 });
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Déverrouiller mon budget" }).click();
  await page.getByRole("heading", { name: "Mon budget personnel" }).waitFor({ timeout: 30000 });

  await page.getByRole("button", { name: "Quitter cet espace" }).click();
  await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
  await page.goto(base + "/budget-personnel", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Confirmer ton identité" }).waitFor({ timeout: 20000 });

  await page.setViewportSize({ width: 1365, height: 900 });
  await page.getByRole("link", { name: "Annuler et revenir à Mon espace" }).click();
  await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
  await page.getByRole("link", { name: "Ouvrir mon budget personnel" }).click();
  await page.getByRole("heading", { name: "Confirmer ton identité" }).waitFor({ timeout: 20000 });
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Déverrouiller mon budget" }).click();
  await page.getByRole("heading", { name: "Mon budget personnel" }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Quitter cet espace" }).click();
  await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });

  if (errors.length) throw new Error("Browser runtime errors: " + errors.join(" | "));
  console.log("PASS protected spaces: password before company/budget opening, leave clears access, session remains active.");
} finally {
  await browser.close();
}
