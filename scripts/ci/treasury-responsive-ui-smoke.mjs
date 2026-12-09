import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const base = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!email || !password) throw new Error("L'audit Trésorerie nécessite le compte de recette local et isolé.");

const screens = [
  [320,740],[340,740],[360,800],[390,844],[430,932],[480,900],
  [768,1024],[820,1180],[1023,768],[1024,768],
  [1280,720],[1440,900],[1920,1080],
];
const errors = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
mkdirSync("test-results/treasury-responsive", { recursive:true });

const browser = await chromium.launch({ headless:true, args:["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport:{width:1280,height:720}, deviceScaleFactor:1 });
  page.setDefaultTimeout(25000);
  page.on("pageerror", error => errors.push(error.message));

  await page.goto(base+"/login",{waitUntil:"domcontentloaded"});
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button",{name:"Se connecter"}).click();
  await page.waitForURL(url=>url.pathname==="/espace-personnel",{timeout:30000});
  await page.goto(base+"/espace-personnel/entreprises",{waitUntil:"domcontentloaded"});
  const openCompanyButton = page.getByRole("button",{name:"Ouvrir cette entreprise"}).first();
  const openCompanyForm = openCompanyButton.locator("xpath=ancestor::form");
  await openCompanyForm.locator('input[name="password"]').fill(password);
  await openCompanyButton.click();
  await page.waitForURL(url=>url.pathname==="/dashboard"||url.pathname==="/",{timeout:30000});

  const response = await page.goto(base+"/tresorerie",{waitUntil:"domcontentloaded"});
  assert(response?.ok(), "La page Trésorerie est inaccessible : HTTP "+response?.status());
  const nav = page.locator('nav[aria-label="Navigation Trésorerie"]');
  await nav.waitFor({state:"visible"});

  // The dashboard controls must switch real representations without changing the source data.
  // Wait for the client component to hydrate before interacting with its controlled menu.
  const optionsButton = page.locator('button[aria-controls="treasury-dashboard-options"]');
  await optionsButton.waitFor({state:"visible"});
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

  for (const [width,height] of screens) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(150);
    const state = await page.evaluate(() => {
      const root = document.documentElement;
      const nav = document.querySelector('nav[aria-label="Navigation Trésorerie"]');
      const cards = [...(nav?.querySelectorAll("button") ?? [])];
      const sectionView = document.querySelector('[class*="sectionView"]');
      const overviewGrid = document.querySelector('[class*="overviewGrid"]');
      const navRect = nav?.getBoundingClientRect();
      const sectionViewRect = sectionView?.getBoundingClientRect();
      const overviewRect = overviewGrid?.getBoundingClientRect();
      const navStyle = nav ? getComputedStyle(nav) : null;
      const cardData = cards.map(card => {
        const title = card.querySelector('[class*="navTitle"]');
        const description = card.querySelector('[class*="navSubtitle"]');
        const icon = card.querySelector("svg");
        const cardRect = card.getBoundingClientRect();
        const titleRect = title?.getBoundingClientRect();
        const descriptionRect = description?.getBoundingClientRect();
        const iconRect = icon?.getBoundingClientRect();
        const titleStyle = title ? getComputedStyle(title) : null;
        const descriptionStyle = description ? getComputedStyle(description) : null;
        const textMetrics = element => {
          if (!element) return { lineCount:0, rect:null };
          const range = document.createRange();
          range.selectNodeContents(element);
          const rect = range.getBoundingClientRect();
          return { lineCount:range.getClientRects().length, rect:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom} };
        };
        const titleText = textMetrics(title);
        const descriptionText = textMetrics(description);
        return {
          title: title?.textContent?.trim() ?? "",
          description: description?.textContent?.trim() ?? "",
          cardWidth: card.clientWidth,
          cardScrollWidth: card.scrollWidth,
          cardRect: {left:cardRect.left,right:cardRect.right,top:cardRect.top,bottom:cardRect.bottom},
          titleRect: titleRect ? {left:titleRect.left,right:titleRect.right,top:titleRect.top,bottom:titleRect.bottom,height:titleRect.height} : null,
          descriptionRect: descriptionRect ? {left:descriptionRect.left,right:descriptionRect.right,top:descriptionRect.top,bottom:descriptionRect.bottom,height:descriptionRect.height} : null,
          iconRect: iconRect ? {left:iconRect.left,right:iconRect.right,top:iconRect.top,bottom:iconRect.bottom} : null,
          titleScrollWidth: title?.scrollWidth ?? 0,
          titleClientWidth: title?.clientWidth ?? 0,
          titleScrollHeight: title?.scrollHeight ?? 0,
          titleClientHeight: title?.clientHeight ?? 0,
          titleOverflowX: titleStyle?.overflowX ?? "",
          titleOverflowY: titleStyle?.overflowY ?? "",
          titleTextOverflow: titleStyle?.textOverflow ?? "",
          titleLineClamp: titleStyle?.webkitLineClamp ?? "none",
          titleWhiteSpace: titleStyle?.whiteSpace ?? "",
          titleLineCount: titleText.lineCount,
          titleTextRect: titleText.rect,
          descriptionScrollWidth: description?.scrollWidth ?? 0,
          descriptionClientWidth: description?.clientWidth ?? 0,
          descriptionScrollHeight: description?.scrollHeight ?? 0,
          descriptionClientHeight: description?.clientHeight ?? 0,
          descriptionOverflowX: descriptionStyle?.overflowX ?? "",
          descriptionOverflowY: descriptionStyle?.overflowY ?? "",
          descriptionTextOverflow: descriptionStyle?.textOverflow ?? "",
          descriptionLineClamp: descriptionStyle?.webkitLineClamp ?? "none",
          descriptionWhiteSpace: descriptionStyle?.whiteSpace ?? "",
          descriptionLineCount: descriptionText.lineCount,
          descriptionTextRect: descriptionText.rect,
        };
      });
      const tableWraps = [...document.querySelectorAll('[class*="tableWrap"]')];
      return {
        documentWidth:root.scrollWidth,
        viewportWidth:root.clientWidth,
        navDisplay:navStyle?.display ?? "missing",
        navColumns:navStyle ? navStyle.gridTemplateColumns.split(" ").length : 0,
        navRows:[...new Set(cards.map(card => Math.round(card.getBoundingClientRect().top)))].length,
        navRowTops:cards.map(card => Math.round(card.getBoundingClientRect().top)),
        navGridRows:cards.map(card => getComputedStyle(card).gridRowStart),
        navGridColumns:cards.map(card => getComputedStyle(card).gridColumnStart),
        navWidth:navRect?.width ?? 0,
        navBottom:navRect?.bottom ?? 0,
        sectionViewExists:!!sectionView,
        panelTop:sectionViewRect?.top ?? -1,
        panelHeight:sectionViewRect?.height ?? 0,
        panelText:sectionView?.innerText?.trim() ?? "",
        panelDisplay:sectionView ? getComputedStyle(sectionView).display : "missing",
        overviewBottom:overviewRect?.bottom ?? -1,
        navTop:navRect?.top ?? -1,
        dashboardBounds: (() => {
          const dashboard = document.querySelector('[class*="overviewGrid"] [class*="dashboard"]');
          if (!dashboard) return null;
          const rect = dashboard.getBoundingClientRect();
          return {top:rect.top,bottom:rect.bottom,height:rect.height};
        })(),
        ancestors: (() => { const result=[]; let el=nav; for(let i=0;el && i<7;i++,el=el.parentElement){const rect=el.getBoundingClientRect();const style=getComputedStyle(el);result.push({tag:el.tagName,className:typeof el.className==="string"?el.className:"",width:rect.width,left:rect.left,display:style.display,gridTemplateColumns:style.gridTemplateColumns,flex:style.flex,minWidth:style.minWidth,overflowX:style.overflowX});} return result; })(),
        cardData,
        tableWraps:tableWraps.map(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,overflowX:getComputedStyle(el).overflowX})),
      };
    });

    assert(state.documentWidth <= state.viewportWidth + 2,
      `Débordement horizontal Trésorerie à ${width}x${height}: ${state.documentWidth} > ${state.viewportWidth}`);
    assert(state.cardData.length === 9,
      `Les neuf cartes ne sont pas toutes présentes à ${width}x${height}: ${state.cardData.length}`);
    const expectedColumns = width < 1024 ? 3 : 9;
    const expectedRows = width < 1024 ? 3 : 1;
    assert(state.navDisplay === "grid",
      `La navigation Trésorerie doit utiliser CSS Grid à ${width}x${height}: display=${state.navDisplay}`);
    assert(state.navColumns === expectedColumns,
      `Grille incorrecte à ${width}x${height}: ${state.navColumns} colonnes au lieu de ${expectedColumns}`);
    assert(state.navRows === expectedRows,
      `Répartition incorrecte à ${width}x${height}: ${state.navRows} lignes au lieu de ${expectedRows}; tops=${JSON.stringify(state.navRowTops)}; gridRows=${JSON.stringify(state.navGridRows)}; gridColumns=${JSON.stringify(state.navGridColumns)}`);
    assert(state.navWidth <= state.viewportWidth + 2,
      `Navigation plus large que le viewport à ${width}x${height}`);
    if (state.sectionViewExists) {
      assert(state.panelTop >= state.navBottom - 1,
        `Le contenu de la rubrique doit être placé sous la navigation à ${width}x${height} (nav bas=${state.navBottom}, contenu haut=${state.panelTop})`);
      assert(state.panelHeight > 0 && state.panelDisplay !== "none" && state.panelText.length > 0,
        `Le contenu de la rubrique sélectionnée n'est pas visible sous les icônes à ${width}x${height}`);
    } else {
      assert(state.overviewBottom > 0 && state.overviewBottom <= state.navTop + 1,
        `Le tableau de bord doit précéder la navigation à ${width}x${height} (tableau bas=${state.overviewBottom}, navigation haut=${state.navTop})`);
    }
    // The dashboard is rendered below the global app shell and treasury navigation.
    // Its viewport-relative top/bottom include unrelated page chrome; only its own
    // rendered height determines whether the dashboard content can fit.
    assert(state.dashboardBounds && state.dashboardBounds.height <= height + 2,
      `Le tableau de bord dépasse la hauteur du viewport à ${width}x${height}: ${JSON.stringify(state.dashboardBounds)}`);

    for (const card of state.cardData) {
      assert(card.title && card.description, `Carte incomplète à ${width}x${height}`);
      assert(card.iconRect, `Icône absente : ${card.title} à ${width}x${height}`);
      assert(card.cardScrollWidth <= card.cardWidth + 2,
        `Débordement interne de la carte ${card.title} à ${width}x${height}: viewport=${state.viewportWidth}px, nav=${state.navWidth}px, carte=${card.cardWidth}px, scroll=${card.cardScrollWidth}px, titre=${card.titleClientWidth}/${card.titleScrollWidth}px, description=${card.descriptionClientWidth}/${card.descriptionScrollWidth}px, ancêtres=${JSON.stringify(state.ancestors)}, icône=${JSON.stringify(card.iconRect)}`);
      for (const [label,rect] of [["titre",card.titleRect],["description",card.descriptionRect],["icône",card.iconRect]]) {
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

    // Verify each operational section opens in a dedicated view and returns to the dashboard.
    const buttons = nav.locator("button");
    for (let index=1; index<9; index++) {
      const button = buttons.nth(index);
      const expectedTitle = (await button.locator('[class*="navTitle"]').textContent())?.trim() ?? "";
      await button.click();
      await nav.waitFor({state:"hidden"});
      const sectionState = await page.evaluate(() => {
        const view = document.querySelector('[class*="sectionView"]');
        const back = view?.querySelector('button[aria-label="Retour au tableau de bord"]');
        const heading = view?.querySelector('h2');
        const panel = view?.querySelector('[class*="panel"]');
        const icon = back?.querySelector("svg path");
        return {
          visible:!!view && getComputedStyle(view).display !== "none",
          title:heading?.textContent?.trim() ?? "",
          panelVisible:!!panel && panel.getBoundingClientRect().height > 0 && !!panel.innerText.trim(),
          backExists:!!back,
          backText:back?.textContent?.trim() ?? "",
          backIconStroke:icon ? getComputedStyle(icon).stroke : "",
          backIconWidth:back?.querySelector("svg")?.getBoundingClientRect().width ?? 0,
          backBackground:back ? getComputedStyle(back).backgroundColor : "",
          backBorderWidth:back ? getComputedStyle(back).borderWidth : "",
          navigationStillVisible:!!document.querySelector('nav[aria-label="Navigation Trésorerie"]'),
        };
      });
      assert(sectionState.visible && sectionState.panelVisible,
        `La vue dédiée de la rubrique ${index+1} est absente ou masquée à ${width}x${height}`);
      assert(sectionState.title === expectedTitle,
        `Le titre de la vue dédiée ${index+1} est incorrect à ${width}x${height}`);
      assert(sectionState.backExists && sectionState.backText === "",
        `Le retour de la rubrique ${index+1} doit être une icône seule, sans texte`);
      assert(sectionState.backIconStroke !== "none" && sectionState.backIconWidth === 18,
        `L'icône de retour de la rubrique ${index+1} n'a pas le style attendu`);
      assert(sectionState.backBackground === "rgba(0, 0, 0, 0)" && sectionState.backBorderWidth === "0px",
        `Le bouton retour de la rubrique ${index+1} possède encore un fond ou une bordure`);
      assert(!sectionState.navigationStillVisible,
        `La navigation principale reste visible dans la vue dédiée ${index+1}`);
      await page.getByRole("button",{name:"Retour au tableau de bord"}).click();
      await nav.waitFor({state:"visible"});
      assert(await page.locator('[class*="dashboard"]').count() > 0,
        `Le tableau de bord ne réapparaît pas après retour de la rubrique ${index+1}`);
    }

    await page.screenshot({path:resolve(`test-results/treasury-responsive/treasury-${width}x${height}.png`),fullPage:true});
    process.stdout.write(`OK Trésorerie ${width}x${height}: 9 cartes, ${state.navColumns} colonnes, aucun débordement\n`);
  }

  assert(errors.length===0,"Erreurs JavaScript dans la Trésorerie : "+errors.join(" | "));
} finally {
  await browser.close();
}
