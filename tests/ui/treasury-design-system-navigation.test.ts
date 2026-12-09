import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Trésorerie — navigation et tableau de bord", () => {
  const navigation = readFileSync(resolve(process.cwd(), "src/components/treasury-navigation.tsx"), "utf8");
  const styles = readFileSync(resolve(process.cwd(), "src/components/treasury-navigation.module.css"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "src/app/(app)/tresorerie/page.tsx"), "utf8");

  it("expose les neuf espaces comme commandes accessibles", () => {
    const ids = ["dashboard", "accounts", "receipts", "disbursements", "transfers", "reconciliation", "forecasts", "cashJournal", "reports"];
    for (const id of ids) expect(navigation).toContain(`id: "${id}"`);
    expect(navigation).toContain('aria-label="Navigation Trésorerie"');
    expect(navigation).toContain('aria-current={active === item.id ? "page" : undefined}');
    expect(navigation).toContain('onClick={() => setActive(item.id)}');
    expect(navigation).not.toContain("sectionPicker");
    expect(navigation).not.toContain("<select");
  });

  it("préserve les libellés sur plusieurs lignes sans troncature", () => {
    expect(styles).toMatch(/white-space:\s*normal/);
    expect(styles).toMatch(/overflow-wrap:\s*anywhere/);
    expect(styles).toMatch(/overflow:\s*visible/);
    expect(styles).toMatch(/text-overflow:\s*clip/);
    expect(styles).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(styles).toMatch(/grid-template-columns:\s*repeat\(9,\s*minmax\(0,\s*1fr\)\)/);
    expect(styles).toMatch(/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
    for (const description of [
      'description: "Banque, chèque, caisse & Mobile Money"',
      'description: "Entrées de fonds"',
      'description: "Sorties de fonds"',
      'description: "Mouvements internes"',
      'title: "Rapprochements", description: "Relevés & contrôles"',
      'description: "Flux & échéances"',
      'description: "Historique des opérations"',
      'description: "Analyses & synthèses"',
    ]) expect(navigation).toContain(description);
  });

  it("affiche le tableau de bord et les activités récentes côte à côte", () => {
    expect(page).toContain("<h1>TRÉSORERIE</h1>");
    expect(navigation).toContain("styles.overviewGrid");
    expect(navigation).toContain("styles.overviewPanel");
    expect(navigation).toContain('aria-labelledby="treasury-dashboard-title"');
    expect(navigation).toContain('aria-labelledby="treasury-activities-title"');
    expect(navigation).toContain("<h2 id=\"treasury-dashboard-title\">Tableau de bord</h2>");
    expect(navigation).toContain("<h2 id=\"treasury-activities-title\">Activités récentes</h2>");
    expect(navigation).toContain("{dashboard}");
    expect(navigation).toContain("{activities}");
    expect(styles).toMatch(/\.overviewGrid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/);
  });

  it("maintient la grille responsive sans réduire les neuf destinations", () => {
    expect(styles).toMatch(/@media \(max-width:\s*1023px\)[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
    expect(styles).toMatch(/@media \(min-width:\s*1024px\)[\s\S]*?grid-template-columns:\s*repeat\(9,\s*minmax\(0,\s*1fr\)\)/);
    expect(styles).not.toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(styles).not.toMatch(/@media \(max-width:\s*560px\)[\s\S]*?\.sectionsGridContainer[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(styles).not.toMatch(/@media \(max-width:\s*900px\)[\s\S]*?\.sectionsGridContainer[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(navigation).toContain('description: "Soldes & flux"');
  });
});
