import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const assert = (condition, message) => { if (!condition) throw new Error(message); };

try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  await page.goto(baseUrl + "/ci/form-navigation", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Fixture CI — protection des formulaires" }).waitFor();
  // The server-rendered heading can appear before React effects attach global guards.
  await page.waitForFunction(() => document.documentElement.dataset.formNavigationGuard === "ready");

  // Cancel must preserve both URL and the user's entered value.
  await page.getByRole("textbox", { name: "Nom de test" }).fill("saisie à conserver");
  let dialogCount = 0;
  const cancelDialog = dialog => { dialogCount++; void dialog.dismiss(); };
  page.on("dialog", cancelDialog);
  await page.getByRole("link", { name: "Lien interne vers connexion" }).click();
  await page.waitForTimeout(150);
  page.off("dialog", cancelDialog);
  assert(dialogCount === 1, "La navigation interne n'a pas demandé confirmation.");
  assert(new URL(page.url()).pathname === "/ci/form-navigation", "La navigation annulée a quitté le formulaire.");
  assert(await page.getByRole("textbox", { name: "Nom de test" }).inputValue() === "saisie à conserver",
    "La saisie a été perdue après annulation.");

  // Accepting the prompt must let the internal link navigate.
  const acceptDialog = dialog => void dialog.accept();
  page.on("dialog", acceptDialog);
  await page.getByRole("link", { name: "Lien interne vers connexion" }).click();
  await page.waitForURL(url => url.pathname === "/login");
  page.off("dialog", acceptDialog);

  // Browser back: cancelling the popstate prompt must restore the current route.
  await page.goBack();
  await page.waitForURL(url => url.pathname === "/ci/form-navigation");
  await page.waitForFunction(() => document.documentElement.dataset.formNavigationGuard === "ready");
  await page.getByRole("textbox", { name: "Nom de test" }).fill("historique à protéger");
  let backDialogCount = 0;
  const cancelBack = dialog => { backDialogCount++; void dialog.dismiss(); };
  page.on("dialog", cancelBack);
  await page.goBack({ waitUntil: "domcontentloaded", timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(200);
  page.off("dialog", cancelBack);
  assert(backDialogCount === 1, "Le retour navigateur n'a pas demandé confirmation.");
  assert(new URL(page.url()).pathname === "/ci/form-navigation", "Le retour annulé n'a pas restauré la route.");

  // Imperative navigation must also be guarded.
  await page.getByRole("button", { name: "Navigation impérative" }).click();
  await page.waitForURL(url => url.pathname === "/login");
  assert(errors.length === 0, "Erreurs JavaScript : " + errors.join(" | "));
  process.stdout.write("OK FORM-01 navigateur : lien interne, annulation, conservation, acceptation, retour, navigation impérative\n");
} finally {
  await browser.close();
}
