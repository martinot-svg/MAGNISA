import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const base = process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000";
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!email || !password) throw new Error("Le test Compte personnel nécessite le compte de recette local et isolé.");

const screens = [[390,844],[800,1280],[1366,768]];
const routes = [
  { title:"Mon identité", href:"/espace-personnel/identite", heading:"Mon identité", back:"detail" },
  { title:"Mes entreprises", href:"/espace-personnel/entreprises", heading:"Mes entreprises", back:"detail" },
  { title:"Organisations et accès", href:"/choisir-organisation", heading:"Choisir une organisation", back:"chooser" },
  { title:"Mes invitations", href:"/espace-personnel/invitations", heading:"Mes invitations", back:"detail" },
  { title:"Historique des invitations", href:"/espace-personnel/historique-invitations", heading:"Historique des invitations", back:"detail" },
  { title:"Budget personnel", href:"/budget-personnel", heading:["Confirmer ton identité","Mon budget personnel"], back:"budget" },
  { title:"Paramètres", href:"/espace-personnel/parametres", heading:"Paramètres personnels", back:"detail" },
];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const browser = await chromium.launch({ headless:true, args:["--no-sandbox"] });
mkdirSync("test-results/personal-space",{recursive:true});
const errors = [];
const checked = [];

try {
  const anonymous = await browser.newPage({viewport:{width:1366,height:768}});
  for (const route of routes) {
    await anonymous.goto(base+route.href,{waitUntil:"domcontentloaded"});
    assert(new URL(anonymous.url()).pathname === "/login", "Route non protégée sans session : "+route.href+" -> "+anonymous.url());
  }
  await anonymous.close();

  const page = await browser.newPage({viewport:{width:1366,height:768}});
  page.setDefaultTimeout(25000);
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base+"/login",{waitUntil:"domcontentloaded"});
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button",{name:"Se connecter"}).click();
  await page.waitForURL(url=>url.pathname==="/espace-personnel",{timeout:30000});

  for (const [width,height] of screens) {
    await page.setViewportSize({width,height});
    await page.goto(base+"/espace-personnel",{waitUntil:"domcontentloaded"});
    const menu = page.locator("#menu-compte-personnel");
    await menu.waitFor({state:"visible"});
    const layout = await menu.evaluate(element => ({
      columns:getComputedStyle(element).gridTemplateColumns.split(" ").length,
      cardCount:element.querySelectorAll(":scope > a").length,
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:document.documentElement.clientWidth,
      cards:[...element.querySelectorAll(":scope > a")].map(card=>({top:Math.round(card.getBoundingClientRect().top),height:Math.round(card.getBoundingClientRect().height)})),
    }));
    const expectedColumns = width >= 1100 ? 3 : 2;
    assert(layout.columns===expectedColumns, "Grille incorrecte à "+width+"px : "+layout.columns+" colonnes.");
    assert(layout.cardCount===7, "Nombre de cartes incorrect à "+width+"px : "+layout.cardCount);
    assert(layout.documentWidth<=layout.viewportWidth+3, "Débordement horizontal du Compte personnel à "+width+"px.");
    const rowHeights = new Map();
    for (const card of layout.cards) {
      const row = rowHeights.get(card.top) || [];
      row.push(card.height);
      rowHeights.set(card.top,row);
    }
    assert([...rowHeights.values()].every(row=>Math.max(...row)-Math.min(...row)<=1), "Cartes d'une même ligne de hauteurs incohérentes à "+width+"px.");
    await page.screenshot({path:resolve("test-results/personal-space/menu-"+width+".png"),fullPage:true});

    for (const route of routes) {
      const link = menu.locator('a[href="'+route.href+'"]');
      assert(await link.count()===1, "Destination absente ou dupliquée pour "+route.title);
      await link.click();
      await page.waitForURL(url=>url.pathname===route.href,{timeout:20000});
      const heading = (await page.locator("h1").first().innerText()).trim();
      const validHeadings = Array.isArray(route.heading) ? route.heading : [route.heading];
      assert(validHeadings.includes(heading), "Écran incorrect pour "+route.title+" : "+heading);
      const horizontal = await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+3);
      assert(horizontal, "Débordement horizontal sur "+route.href+" à "+width+"px.");

      if (route.back==="detail") {
        await page.getByRole("link",{name:/Retour au menu du compte personnel/}).click();
      } else if (route.back==="chooser") {
        await page.getByRole("link",{name:/Retour à mon espace personnel/}).click();
      } else {
        const budgetHeading = heading;
        if (budgetHeading==="Confirmer ton identité") {
          await page.getByRole("link",{name:/Annuler et revenir à Mon espace/}).click();
        } else {
          await page.getByRole("button",{name:"Quitter cet espace"}).click();
        }
      }
      await page.waitForURL(url=>url.pathname==="/espace-personnel",{timeout:20000});
      checked.push({width,height,route:route.href,heading,back:"ok"});
    }
  }

  assert(errors.length===0,"Erreurs JavaScript navigateur : "+errors.join(" | "));
  process.stdout.write("PASS Compte personnel : 7 cartes, 7 destinations, 7 retours, 3 largeurs, routes protégées. "+checked.length+" parcours validés.\n");
} finally {
  await browser.close();
}
