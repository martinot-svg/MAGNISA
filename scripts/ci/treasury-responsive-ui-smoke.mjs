import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const base = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!email || !password) throw new Error("L'audit Trésorerie nécessite le compte de recette local et isolé.");

const screens = [
  [320, 740], [340, 740], [360, 800], [375, 812], [390, 844], [430, 932], [480, 900],
  [768, 1024], [820, 1180], [1023, 768], [1024, 768],
  [1280, 720], [1440, 900], [1920, 1080],
];
const errors = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
mkdirSync("test-results/treasury-responsive", { recursive: true });

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(25000);
  page.on("pageerror", error => errors.push(error.message));

  await page.goto(base + "/login", { waitUntil: "domcontentloaded" });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(url => url.pathname === "/espace-personnel", { timeout: 30000 });
  await page.goto(base + "/espace-personnel/entreprises", { waitUntil: "domcontentloaded" });
  const openCompanyButton = page.getByRole("button", { name: "Ouvrir cette entreprise" }).first();
  const openCompanyForm = openCompanyButton.locator("xpath=ancestor::form");
  await openCompanyForm.locator('input[name="password"]').fill(password);
  await openCompanyButton.click();
  await page.waitForURL(url => url.pathname === "/dashboard" || url.pathname === "/", { timeout: 30000 });

  const response = await page.goto(base + "/tresorerie", { waitUntil: "domcontentloaded" });
  assert(response?.ok(), "La page Trésorerie est inaccessible : HTTP " + response?.status());
  const nav = page.locator('nav[aria-label="Navigation Trésorerie"]');
  await nav.waitFor({ state: "visible" });

  // The dashboard controls must switch real representations without changing the source data.
  // Wait for the client component to hydrate before interacting with its controlled menu.
  const optionsButton = page.locator('button[aria-controls="treasury-dashboard-options"]');
  await optionsButton.waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() =>
    document.querySelector('button[aria-controls="treasury-dashboard-options"]')?.getAttribute("aria-expanded") === "false"
  );
  await optionsButton.click();
  await page.waitForFunction(() =>
    document.querySelector('button[aria-controls="treasury-dashboard-options"]')?.getAttribute("aria-expanded") === "true"
  );
  const chartModeInput = value => page.locator(`input[name="treasury-chart-type"][value="${value}"]`);
  await chartModeInput("bars").check();
  assert((await page.locator('[class*="chartMode"]').textContent())?.trim() === "Barres",
    "Le mode Barres n'est pas appliqué immédiatement");
  await chartModeInput("donut").check();
  assert((await page.locator('[class*="chartMode"]').textContent())?.trim() === "Graphique circulaire",
    "Le mode circulaire n'est pas appliqué immédiatement");
  await chartModeInput("line").check();
  const activityToggle = page.getByLabel("Afficher l’activité récente");
  await activityToggle.uncheck();
  assert(await page.locator('[class*="activityCard"]').count() === 0,
    "L'activité récente reste affichée après désactivation");
  await activityToggle.check();
  assert(await page.locator('[class*="activityCard"]').count() === 1,
    "L'activité récente ne réapparaît pas après réactivation");
  await optionsButton.click();

  for (const [width, height] of screens) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const state = await page.evaluate(() => {
      const root = document.documentElement;
      const nav = document.querySelector('nav[aria-label="Navigation Trésorerie"]');
      const cards = [...(nav?.querySelectorAll("button") ?? [])];
      const navRect = nav?.getBoundingClientRect();
      const navStyle = nav ? getComputedStyle(nav) : null;
      const cardData = cards.map(card => {
        const title = card.querySelector('[class*="navTitle"]');
        const description = card.querySelector('[class*="navDescription"]');
        const icon = card.querySelector("svg");
        const cardRect = card.getBoundingClientRect();
        const titleRect = title?.getBoundingClientRect();
        const descriptionRect = description?.getBoundingClientRect();
        const iconRect = icon?.getBoundingClientRect();
        const titleStyle = title ? getComputedStyle(title) : null;
        const descriptionStyle = description ? getComputedStyle(description) : null;
        const textMetrics = element => {
          if (!element) return { lineCount: 0 };
          const range = document.createRange();
          range.selectNodeContents(element);
          return { lineCount: range.getClientRects().length };
        };
        return {
          title: title?.textContent?.trim() ?? "",
          description: description?.textContent?.trim() ?? "",
          cardWidth: card.clientWidth,
          cardScrollWidth: card.scrollWidth,
          cardRect: { left: cardRect.left, right: cardRect.right, top: cardRect.top, bottom: cardRect.bottom },
          titleRect: titleRect ? { left: titleRect.left, right: titleRect.right, top: titleRect.top, bottom: titleRect.bottom, height: titleRect.height } : null,
          descriptionRect: descriptionRect ? { left: descriptionRect.left, right: descriptionRect.right, top: descriptionRect.top, bottom: descriptionRect.bottom, height: descriptionRect.height } : null,
          iconRect: iconRect ? { left: iconRect.left, right: iconRect.right, top: iconRect.top, bottom: iconRect.bottom } : null,
          titleScrollWidth: title?.scrollWidth ?? 0,
          titleClientWidth: title?.clientWidth ?? 0,
          titleScrollHeight: title?.scrollHeight ?? 0,
          titleClientHeight: title?.clientHeight ?? 0,
          descriptionScrollWidth: description?.scrollWidth ?? 0,
          descriptionClientWidth: description?.clientWidth ?? 0,
          descriptionScrollHeight: description?.scrollHeight ?? 0,
          descriptionClientHeight: description?.clientHeight ?? 0,
          titleLineCount: textMetrics(title).lineCount,
          descriptionLineCount: textMetrics(description).lineCount,
        };
      });
      const tableWraps = [...document.querySelectorAll('[class*="tableWrap"]')];
      const activityTables = [...document.querySelectorAll('table[class*="activityTable"]')].map(table => ({
        fontSize: Number.parseFloat(getComputedStyle(table).fontSize),
        cells: [...table.querySelectorAll("th, td")].map(cell => ({
          text: cell.textContent?.trim() ?? "",
          width: cell.clientWidth,
          scrollWidth: cell.scrollWidth,
          height: cell.clientHeight,
          scrollHeight: cell.scrollHeight,
          whiteSpace: getComputedStyle(cell).whiteSpace,
          rect: (() => { const r = cell.getBoundingClientRect(); return { left: r.left, right: r.right }; })(),
        })),
      }));
      return {
        documentWidth: root.scrollWidth,
        viewportWidth: root.clientWidth,
        navDisplay: navStyle?.display ?? "missing",
        navColumns: navStyle ? navStyle.gridTemplateColumns.split(" ").length : 0,
        navRows: [...new Set(cards.map(card => Math.round(card.getBoundingClientRect().top)))].length,
        navRowTops: cards.map(card => Math.round(card.getBoundingClientRect().top)),
        navGridRows: cards.map(card => getComputedStyle(card).gridRowStart),
        navGridColumns: cards.map(card => getComputedStyle(card).gridColumnStart),
        navWidth: navRect?.width ?? 0,
        navBottom: navRect?.bottom ?? 0,
        ancestors: (() => { const result = []; let el = nav; for (let i = 0; el && i < 7; i++, el = el.parentElement) { const rect = el.getBoundingClientRect(); const style = getComputedStyle(el); result.push({ tag: el.tagName, className: typeof el.className === "string" ? el.className : "", width: rect.width, left: rect.left, display: style.display, gridTemplateColumns: style.gridTemplateColumns, flex: style.flex, minWidth: style.minWidth, overflowX: style.overflowX }); } return result; })(),
        cardData,
        tableWraps: tableWraps.map(el => ({ width: el.clientWidth, scrollWidth: el.scrollWidth, overflowX: getComputedStyle(el).overflowX })),
        activityTables,
      };
    });

    assert(state.documentWidth <= state.viewportWidth + 2,
      `Débordement horizontal Trésorerie à ${width}x${height}: ${state.documentWidth} > ${state.viewportWidth}`);
    assert(state.cardData.length === 9,
      `Les neuf cartes ne sont pas toutes présentes à ${width}x${height}: ${state.cardData.length}`);

    // --- Contrat responsive Trésorerie ---
    // Mobile/tablette : 3 colonnes × 3 lignes, sans exception de largeur.
    // Desktop : 9 colonnes sur une seule ligne.
    const expectedColumns = width <= 1023 ? 3 : 9;
    const expectedRows = width <= 1023 ? 3 : 1;
    assert(state.navDisplay === "grid",
      `La navigation Trésorerie doit utiliser CSS Grid à ${width}x${height}: display=${state.navDisplay}`);
    // -------------------------------------------------------------------------------------------

    assert(state.navColumns === expectedColumns,
      `Grille incorrecte à ${width}x${height}: ${state.navColumns} colonnes au lieu de ${expectedColumns}`);
    assert(state.navRows === expectedRows,
      `Répartition incorrecte à ${width}x${height}: ${state.navRows} lignes au lieu de ${expectedRows}; tops=${JSON.stringify(state.navRowTops)}; gridRows=${JSON.stringify(state.navGridRows)}; gridColumns=${JSON.stringify(state.navGridColumns)}`);
    assert(state.navWidth <= state.viewportWidth + 2,
      `Navigation plus large que le viewport à ${width}x${height}`);

    for (const card of state.cardData) {
      assert(card.title && card.description, `Carte incomplète à ${width}x${height}`);
      assert(card.iconRect, `Icône absente : ${card.title} à ${width}x${height}`);
      assert(card.cardScrollWidth <= card.cardWidth + 2,
        `Débordement interne de la carte ${card.title} à ${width}x${height}: viewport=${state.viewportWidth}px, nav=${state.navWidth}px, carte=${card.cardWidth}px, scroll=${card.cardScrollWidth}px, titre=${card.titleClientWidth}/${card.titleScrollWidth}px, description=${card.descriptionClientWidth}/${card.descriptionScrollWidth}px, ancêtres=${JSON.stringify(state.ancestors)}, icône=${JSON.stringify(card.iconRect)}`);
      for (const [label, rect] of [["titre", card.titleRect], ["description", card.descriptionRect], ["icône", card.iconRect]]) {
        assert(rect && rect.left >= card.cardRect.left - 1 && rect.right <= card.cardRect.right + 1,
          `${label} hors de la carte ${card.title} à ${width}x${height}`);
      }
      assert(card.titleScrollWidth <= card.titleClientWidth + 1,
        `Titre tronqué ou débordant : ${card.title} à ${width}x${height}`);
      assert(card.descriptionScrollWidth <= card.descriptionClientWidth + 1,
        `Sous-texte tronqué ou débordant : ${card.description} à ${width}x${height}`);
      assert(card.titleScrollHeight <= card.titleClientHeight + 1,
        `Titre coupé verticalement : ${card.title} à ${width}x${height}`);
      assert(card.descriptionScrollHeight <= card.descriptionClientHeight + 1,
        `Sous-texte coupé verticalement : ${card.title} à ${width}x${height}`);
      assert(card.titleLineCount >= 1 && card.descriptionLineCount >= 1,
        `Titre ou sous-texte invisible : ${card.title} à ${width}x${height}`);
    }
    for (const table of state.tableWraps) {
      assert(table.scrollWidth <= table.width + 2,
        `Débordement horizontal dans un tableau à ${width}x${height}`);
    }
    for (const table of state.activityTables) {
      if (width <= 767) {
        assert(table.fontSize >= 12,
          `Police des activités récentes inférieure à 12px à ${width}x${height}: ${table.fontSize}px`);
      }
      for (const cell of table.cells) {
        assert(cell.scrollWidth <= cell.width + 1,
          `Texte horizontalement coupé dans les activités récentes à ${width}x${height}: ${cell.text}`);
        assert(cell.scrollHeight <= cell.height + 1,
          `Texte verticalement coupé dans les activités récentes à ${width}x${height}: ${cell.text}`);
      }
    }

    // La Vue générale reste dans la page ; les huit autres sections s’ouvrent en dialogue.
    const buttons = nav.locator("button");
    for (let index = 0; index < 9; index++) {
      const button = buttons.nth(index);
      const expectedTitle = (await button.locator('[class*="navTitle"]').textContent())?.trim() ?? "";
      await button.click();
      await page.waitForFunction(index => {
        const buttons = document.querySelectorAll('nav[aria-label="Navigation Trésorerie"] button');
        return buttons[index]?.getAttribute("aria-current") === "page";
      }, index, { timeout: 5000 });
      assert(await nav.isVisible(),
        `La navigation doit rester visible après sélection de ${expectedTitle} à ${width}x${height}`);
      assert(await button.getAttribute("aria-current") === "page",
        `La carte ${expectedTitle} n’est pas marquée comme sélectionnée`);
      if (index === 0) {
        assert(await page.getByRole("dialog").count() === 0,
          "La Vue générale ne doit pas s’ouvrir dans une fenêtre modale");
        assert(await page.locator("#treasury-dashboard-title").isVisible(),
          "Le tableau de bord doit rester visible dans la Vue générale");
        assert(await page.locator("#treasury-activities-title").isVisible(),
          "Les activités récentes doivent rester visibles dans la Vue générale");
      } else {
        const dialog = page.getByRole("dialog");
        await dialog.waitFor({ state: "visible", timeout: 5000 });
        assert((await dialog.locator("h2").textContent())?.trim() === expectedTitle,
          `La fenêtre ouverte ne correspond pas à la section ${expectedTitle}`);
        await dialog.getByRole("button", { name: "Fermer la section" }).click();
        // Vérifier la disparition du portail complet, pas seulement celle d'un éventuel
        // dialogue imbriqué dans le contenu de la section.
        await page.waitForFunction(() =>
          !document.querySelector('[class*="modalBackdrop"]')
        , undefined, { timeout: 10000 });
        await page.waitForFunction(() => {
          const dashboard = document.querySelector('nav[aria-label="Navigation Trésorerie"] button');
          return dashboard?.getAttribute("aria-current") === "page";
        }, undefined, { timeout: 5000 });
        assert(await nav.isVisible(),
          `La navigation doit rester accessible après fermeture de ${expectedTitle}`);
      }
    }

    await page.screenshot({ path: resolve(`test-results/treasury-responsive/treasury-${width}x${height}.png`), fullPage: true });
    process.stdout.write(`OK Trésorerie ${width}x${height}: 9 cartes, ${state.navColumns} colonnes, aucun débordement\n`);
  }

  assert(errors.length === 0, "Erreurs JavaScript dans la Trésorerie : " + errors.join(" | "));
} finally {
  await browser.close();
}