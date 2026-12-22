import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Read-only authenticated audit. Uses the same temporary local Supabase tenant as the replay workflow.
const base = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!email || !password) throw new Error("Ce test nécessite les identifiants de recette isolés.");

const viewportSet = [[390,844],[800,1280],[1366,768]];
const errors = [];
const pageErrors = [];
const failures = [];
const checked = [];
async function gotoWithRetry(page, url, options = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await page.goto(url, { ...options, waitUntil:"domcontentloaded", timeout:60000 });
    } catch (error) {
      lastError = error;
      if (attempt === 3) break;
      // Next.js may restart its dev server after compiling the full ERP route set.
      // Give the local server a moment to become ready, then retry the same route.
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
  throw lastError;
}
async function gotoHydratedModuleWithRetry(page, url) {
  let lastError;
  const targetPath = new URL(url).pathname;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const errorStart = pageErrors.length;
    try {
      const response = await gotoWithRetry(page, url);
      // A Next.js memory-threshold restart can happen after domcontentloaded:
      // the document exists, but the application shell has not hydrated yet.
      await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({
        state:"visible", timeout:30000
      });
      // A chunk request can fail during the restart even though the shell from
      // the previous document is still present. Reload the route and only fail
      // the audit when the same route keeps producing a runtime page error.
      await page.waitForTimeout(750);
      const routeErrors = pageErrors.slice(errorStart).filter(event => {
        try { return new URL(event.url).pathname === targetPath; }
        catch { return false; }
      });
      if (routeErrors.length) {
        pageErrors.splice(errorStart);
        if (attempt === 3) {
          errors.push(...routeErrors);
          return response;
        }
        await new Promise(resolve => setTimeout(resolve, 3000));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt === 3) break;
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
  throw lastError;
}
const browser = await chromium.launch({ headless:true, args:["--no-sandbox"] });
mkdirSync("test-results/modules-responsive",{recursive:true});

try {
  const page = await browser.newPage({ viewport:{width:1366,height:768}, deviceScaleFactor:1 });
  page.setDefaultTimeout(25000);
  page.on("pageerror", error => pageErrors.push({url:page.url(),message:error.message}));
  await page.goto(base+"/login",{waitUntil:"domcontentloaded"});
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button",{name:"Se connecter"}).click();
  await page.waitForURL(url=>url.pathname==="/espace-personnel",{timeout:30000});
  await page.goto(base+"/espace-personnel/entreprises",{waitUntil:"domcontentloaded"});
  const openCompanyButton = page.getByRole("button", { name: "Ouvrir cette entreprise" }).first();
  const openCompanyForm = openCompanyButton.locator("xpath=ancestor::form");
  await openCompanyForm.locator('input[name="password"]').fill(password);
  await openCompanyButton.click();
  await page.waitForURL(url=>url.pathname==="/dashboard",{timeout:30000});
  await page.locator('.mg-app[data-mg-hydrated="true"]').waitFor({timeout:20000});

  // The Next.js development portal is tooling outside the application. Its floating
  // indicator can overlap the last sidebar item and steal Playwright pointer events.
  // Keep the portal visible for diagnostics, but never let it intercept app controls.
  await page.addStyleTag({ content: "nextjs-portal { pointer-events: none !important; }" });

  // Discover authorized routes from the visible cascade panels.
  const categoryCount = await page.locator(".mg-sidebar .mg-category-card").count();
  const modules = [];
  for (let index = 0; index < categoryCount; index++) {
    try {
      await page.locator(".mg-sidebar .mg-category-card").nth(index).click();
    } catch (error) {
      const overlay = await page.locator("nextjs-portal").evaluate(element =>
        element.shadowRoot?.textContent?.slice(0, 1600) ?? ""
      ).catch(() => "");
      throw new Error("Category navigation click failed at index " + index +
        "; page errors: " + JSON.stringify(pageErrors) +
        "; Next.js overlay: " + overlay +
        "; original error: " + error.message);
    }
    const panel = page.locator(".mg-cascade-panel:not(.mg-cascade-categories) .mg-nav-card");
    await panel.first().waitFor({state:"visible"}).catch(()=>{});
    modules.push(...await panel.evaluateAll(cards =>
      cards.map(card=>({label:card.textContent.trim().replace(/\\s+/g," "),path:card.getAttribute("data-nav-href")}))
        .filter(item=>item.path && item.path.startsWith("/"))
    ));
  }
  const unique = [...new Map(modules.map(m=>[m.path,m])).values()];
  if(unique.length < 20) throw new Error("Le menu de recette ne couvre pas assez de modules : "+unique.length);

  for (const [width,height] of viewportSet) {
    await page.setViewportSize({width,height});
    for (const moduleEntry of unique) {
      const response = await gotoHydratedModuleWithRetry(page, base+moduleEntry.path);
      const state = await page.evaluate(()=>{
        const root = document.documentElement;
        const shell = document.querySelector(".mg-app");
        const tables = [...document.querySelectorAll(".tableWrap")];
        const nav = document.querySelector(".mg-sidebar");
        const controls = [...document.querySelectorAll("button, a.button")].filter(el=>{
          const r=el.getBoundingClientRect();
          return r.width>0 && r.height>0 && !el.hasAttribute("disabled");
        });
        return {
          url:location.pathname,httpWidth:root.clientWidth,pageWidth:root.scrollWidth,
          shellWidth:Math.round(shell?.getBoundingClientRect().width||0),
          tableCount:tables.length,
          tablesScrollSafely:tables.every(el=>getComputedStyle(el).overflowX!=="visible"),
          menuState:nav?.inert===true,
          actions:controls.length,
          mainExists:!!document.querySelector("main#contenu-principal"),
          currencySelectRight: Math.round(document.querySelector(".mg-currency-control select")?.getBoundingClientRect().right ?? 0),
        };
      });
      const issues = [];
      if (!response?.ok()) issues.push("HTTP "+response?.status());
      if (state.url!==moduleEntry.path) issues.push("Redirection inattendue vers "+state.url);
      if (!state.mainExists) issues.push("Zone principale absente");
      if (state.pageWidth>state.httpWidth+3) issues.push("Débordement horizontal "+state.pageWidth+">"+state.httpWidth);
      if (state.currencySelectRight>state.httpWidth+2) issues.push("Sélecteur de devise hors écran "+state.currencySelectRight+">"+state.httpWidth);
      if (!state.tablesScrollSafely) issues.push("Tableau sans défilement de secours");
      if (width<1024 && !state.menuState) issues.push("Menu fermé non inerte");
      checked.push({module:moduleEntry.label,path:moduleEntry.path,width,height,issues,tableCount:state.tableCount,actions:state.actions});
      if (issues.length) {
        const safePath=moduleEntry.path.replace(/[^a-z0-9-]/gi,"-").slice(0,70);
        const screenshot=`test-results/modules-responsive/${width}-${safePath}.png`;
        await page.screenshot({path:resolve(screenshot),fullPage:false});
        failures.push({module:moduleEntry.label,path:moduleEntry.path,width,height,issues,screenshot});
      } else process.stdout.write(`OK module ${width}px ${moduleEntry.path}\n`);
    }
  }
  writeFileSync("test-results/modules-responsive/report.json",JSON.stringify({screens:viewportSet,modules:unique.length,checks:checked.length,checked,failures,errors},null,2));
  process.stdout.write(`Audit ${unique.length} modules, ${checked.length} tailles/écrans : ${failures.length} échecs, ${errors.length} erreurs JavaScript\n`);
  if (failures.length || errors.length) {
    throw new Error("Conformité multi-modules non validée. Voir report.json et captures : "+
      JSON.stringify({failures:failures.slice(0,12),errors:errors.slice(0,5)}));
  }
} finally {
  await browser.close();
}
