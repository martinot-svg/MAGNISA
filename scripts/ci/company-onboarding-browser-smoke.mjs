import { chromium } from "playwright";
import { seedAdultMajorityFixture, stageAdultMajorityFixture } from "./majority-fixtures.mjs";
import { createClient } from "@supabase/supabase-js";
import { randomUUID, randomBytes } from "node:crypto";

const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
if (!apiUrl || !secret) throw new Error("Isolated test environment required.");

const admin = createClient(apiUrl, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Create a dedicated fixture rather than adding another membership to the
// payroll/CRM/stock shared account. This entire DB is disposed after CI.
const runId = randomUUID().slice(0, 12);
const email = `company-wizard-${runId}@magnisa.test`;
const password = randomBytes(22).toString("hex");

let createdUserId = null;
let browser = null;
let staged = false;

try {
  await stageAdultMajorityFixture(admin, email);
  staged = true;

  const { data: createdUser, error: userError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (userError || !createdUser?.user) {
    throw userError ?? new Error("Cannot create dedicated onboarding test user");
  }
  createdUserId = createdUser.user.id;

  await seedAdultMajorityFixture(admin, createdUserId);

  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("requestfailed", (req) => {
    // Ignore aborted navigations, but surface real failures.
    const failure = req.failure();
    if (failure && failure.errorText !== "net::ERR_ABORTED") {
      errors.push(`requestfailed ${req.url()}: ${failure.errorText}`);
    }
  });

  await page.goto(baseUrl + "/login", { waitUntil: "domcontentloaded" });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(
    (u) =>
      ["/dashboard", "/choisir-organisation", "/onboarding", "/espace-personnel"].includes(
        u.pathname
      ),
    { timeout: 30000 }
  );

  await page.goto(baseUrl + "/creer-entreprise", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Créer une entreprise" }).waitFor({ timeout: 20000 });
  await page.locator('main[data-onboarding-hydrated="true"]').waitFor({ timeout: 20000 });

  if (await page.locator("html").evaluate((el) => el.scrollWidth > el.clientWidth + 12)) {
    throw new Error("Wizard has unexpected mobile horizontal overflow");
  }

  // Include the run id so parallel CI runs on a shared DB cannot collide on
  // the .single() lookup below.
  const companyName = `Entreprise navigateur Morombe CI ${runId}`;

  // Real upload fixture: a valid tiny PNG with no commercial data.
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOa1ytYAAAAASUVORK5CYII=",
    "base64"
  );
  await page.locator("#company-color-logo").setInputFiles({
    name: "logo-couleur.png",
    mimeType: "image/png",
    buffer: pixel,
  });
  await page.locator("#company-inverse-logo").setInputFiles({
    name: "logo-inverse.png",
    mimeType: "image/png",
    buffer: pixel,
  });

  await page.locator("#co-legal-name").fill(companyName);
  await page.locator("#co-sector").selectOption("G");
  await page.locator("#co-group").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#co-group").selectOption({ label: "Commerce de détail" });
  await page.locator("#co-activity").selectOption({ label: "Épicerie" });
  await page.getByRole("button", { name: "Suivant" }).click();

  await page.locator("#co-status").selectOption("pending");

  // The region catalogue is fetched asynchronously when step 3 mounts.
  // Wait for the real Madagascar catalogue before interacting: while it is
  // loading the wizard temporarily renders the manual-region fallback input.
  const regionsLoaded = page.waitForResponse(
    (response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/geography" &&
        url.searchParams.get("kind") === "regions" &&
        url.searchParams.get("country") === "MG" &&
        response.ok()
      );
    },
    { timeout: 20000 }
  );
  await page.getByRole("button", { name: "Suivant" }).click();
  await regionsLoaded;

  const regionField = page.locator("#co-region");
  await page.waitForFunction(
    () => {
      const field = document.querySelector("#co-region");
      return (
        field instanceof HTMLSelectElement &&
        Array.from(field.options).some((option) => option.value === "908")
      );
    },
    null,
    { timeout: 15000 }
  );
  await regionField.selectOption({ value: "908" });

  // Do not race React's controlled state update: locality must only become
  // editable after the selected administrative region has been committed.
  await page.waitForFunction(
    () => {
      const field = document.querySelector("#co-locality");
      return field instanceof HTMLInputElement && !field.disabled;
    },
    null,
    { timeout: 10000 }
  );
  await page.locator("#co-locality").fill("Ambahikily");

  const suggestion = page.getByRole("button", { name: /Ambahikily.*Morombe/ }).first();
  await suggestion.waitFor({ timeout: 15000 });
  await suggestion.click();

  await page.locator("#co-address").fill("Morombe, Atsimo-Andrefana");
  await page.getByRole("button", { name: "Suivant" }).click();

  await page.locator("#co-tax").selectOption("IS");
  await page.locator("#co-vat").selectOption("A_VERIFIER");
  await page.getByRole("button", { name: "Suivant" }).click();

  await page
    .getByRole("heading", { name: "Vérifier les données avant de créer l'espace" })
    .waitFor();
  if (!(await page.locator("main").innerText()).includes("Ambahikily")) {
    throw new Error("Entered locality missing in final summary");
  }

  await page.getByRole("button", { name: "Créer mon entreprise" }).click();
  await page.getByRole("heading", { name: "Entreprise créée" }).waitFor({ timeout: 30000 });
  await page
    .getByText("Les logos choisis ont été traités.")
    .waitFor({ timeout: 30000 });

  const { data: created, error } = await admin
    .from("organizations")
    .select("id,name,currency")
    .eq("name", companyName)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  if (error || !created?.id) throw error ?? new Error("No organization was persisted");
  if (created.currency !== "MGA") {
    throw new Error("New organization reference currency must be MGA");
  }

  const { data: settings, error: settingsError } = await admin
    .from("company_settings")
    .select(
      "onboarding_profile,income_tax_regime,vat_status,logo_storage_path,logo_inverse_storage_path,document_theme"
    )
    .eq("organization_id", created.id)
    .single();
  if (settingsError || !settings) {
    throw settingsError ?? new Error("Company settings missing");
  }
  if (
    settings.onboarding_profile?.country !== "MG" ||
    settings.onboarding_profile?.currency !== "MGA"
  ) {
    throw new Error("New organization onboarding metadata must be Madagascar / MGA");
  }

  // A newly provisioned tenant must receive its own owner membership and
  // complete document-number sequences from the shared SaaS provisioning path.
  const { data: ownerMembership, error: membershipError } = await admin
    .from("organization_members")
    .select("role,status")
    .eq("organization_id", created.id)
    .eq("user_id", createdUserId)
    .single();
  if (membershipError || !ownerMembership) {
    throw membershipError ?? new Error("New organization owner membership missing");
  }
  if (ownerMembership.role !== "owner" || ownerMembership.status !== "active") {
    throw new Error("New organization owner membership is not active");
  }

  const { data: sequences, error: sequenceError } = await admin
    .from("number_sequences")
    .select("document_type,prefix,next_value,padding")
    .eq("organization_id", created.id);
  if (sequenceError) throw sequenceError;

  const expectedSequences = {
    quote: "DEV-",
    order: "CMD-",
    invoice: "FAC-",
    credit_note: "AV-",
    payment: "PAY-",
    expense: "DEP-",
  };
  const sequenceByType = new Map((sequences || []).map((row) => [row.document_type, row]));
  const missingSequences = Object.entries(expectedSequences)
    .filter(([type, prefix]) => {
      const row = sequenceByType.get(type);
      return !row || row.prefix !== prefix || row.next_value !== 1 || row.padding !== 5;
    })
    .map(([type]) => type);
  if (missingSequences.length) {
    throw new Error(
      "New organization provisioning defaults missing or incorrect: " +
        missingSequences.join(", ")
    );
  }

  const fields = {
    tax: settings.income_tax_regime === "IS",
    region: settings.onboarding_profile?.regionCode === "908",
    locality: settings.onboarding_profile?.localityName === "Ambahikily",
    vat: settings.vat_status === "A_VERIFIER",
    colorLogo:
      typeof settings.logo_storage_path === "string" &&
      settings.logo_storage_path.includes("/color-"),
    inverseLogo:
      typeof settings.logo_inverse_storage_path === "string" &&
      settings.logo_inverse_storage_path.includes("/inverse-"),
    documentTheme: typeof settings.document_theme?.primaryColor === "string",
  };
  const failed = Object.entries(fields)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
  if (failed.length) {
    throw new Error(
      "Company onboarding persistence validation failed: " + failed.join(", ")
    );
  }

  const openCompanyButton = page
    .getByRole("button", { name: "Ouvrir cette entreprise" })
    .first();
  const openCompanyForm = openCompanyButton.locator("xpath=ancestor::form");
  await openCompanyForm.locator('input[name="password"]').fill(password);
  await openCompanyButton.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 30000 });

  await page.goto(baseUrl + "/parametres", { waitUntil: "domcontentloaded" });
  // Gate on hydration, then assert the persistent topbar title. The old
  // main-branch .mg-content + networkidle race is removed on purpose.
  await page
    .locator('.mg-app[data-mg-hydrated="true"]')
    .waitFor({ state: "visible", timeout: 25000 });
  await page
    .locator(".mg-topbar-title-module")
    .getByRole("heading", { name: "Paramètres de l'entreprise" })
    .waitFor({ timeout: 20000 });

  if (errors.length) {
    throw new Error("Browser errors: " + errors.join(" | "));
  }
  console.log(
    "PASS BROWSER: mobile five-step creation, real locality, declared IS/TVA, company settings"
  );
} finally {
  if (browser) {
    await browser.close().catch(() => {});
  }
  // Best-effort cleanup so a failed run does not leak an auth user or the
  // staged fixture rows into the next CI job.
  if (createdUserId) {
    await admin.auth.admin.deleteUser(createdUserId).catch(() => {});
  } else if (staged) {
    // If createUser failed after staging, we cannot delete by id; log so a
    // human can clean up (the CI DB is still expected to be disposable).
    console.error("Fixture staged but user creation failed for:", email);
  }
}