import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Trésorerie — navigation conforme au Design System", () => {
  const navigation = readFileSync(resolve(process.cwd(), "src/components/treasury-navigation.tsx"), "utf8");
  const styles = readFileSync(resolve(process.cwd(), "src/components/treasury-navigation.module.css"), "utf8");
  const css = styles;
  const dashboard = readFileSync(resolve(process.cwd(), "src/components/treasury-dashboard-chart.tsx"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "src/app/(app)/tresorerie/page.tsx"), "utf8");

  it("conserve les neuf espaces sous forme de cartes accessibles", () => {
    const ids = ["dashboard", "accounts", "receipts", "disbursements", "transfers", "reconciliation", "forecasts", "cashJournal", "reports"];
    for (const id of ids) expect(navigation).toContain(`id: "${id}"`);
    expect(navigation).toContain("aria-pressed={active === item.id}");
    expect(navigation).toContain('active === "dashboard"');
    expect(navigation).toContain('onClick={() => setActive("dashboard")}');
    expect(navigation).not.toContain("sectionPicker");
    expect(navigation).not.toContain("<select");
  });

  it("affiche les titres et sous-titres complets avec retour à la ligne sans troncature", () => {
    expect(styles).toContain("white-space: normal");
    expect(styles).toContain("overflow-wrap: anywhere");
    expect(styles).not.toContain("text-overflow: ellipsis");
    expect(styles).toContain("repeat(9, minmax(0, 1fr))");
    expect(styles).toContain("repeat(3, minmax(0, 1fr))");
    expect(styles).toContain("repeat(2, minmax(0, 1fr))");
    expect(navigation).toContain('description: "Banque, chèque, caisse & Mobile Money"');
    expect(navigation).toContain('description: "Entrées de fonds"');
    expect(navigation).toContain('description: "Sorties de fonds"');
    expect(navigation).toContain('description: "Mouvements internes"');
    expect(navigation).toContain('title: "Rapprochements", description: "Relevés & contrôles"');
    expect(navigation).toContain('description: "Flux & échéances"');
    expect(navigation).toContain('description: "Historique des opérations"');
    expect(navigation).toContain('description: "Analyses & synthèses"');
  });

  it("place le contexte dynamique sous le titre permanent et avant les neuf sections", () => {
    expect(page).toContain("<h1>TRÉSORERIE</h1>");
    expect(navigation).toContain("styles.sectionContext");
    expect(navigation).toContain("styles.sectionTitle");
    expect(navigation).toContain("styles.sectionDescription");
    expect(navigation).toContain("styles.sectionView");
    expect(navigation).toContain("styles.backButton");
    expect(navigation).toContain('aria-label="Retour au tableau de bord"');
    expect(navigation).toContain('stroke="var(--mg-accent-soft-fg)"');
    expect(css).toContain(".backButton");
    expect(css).toContain("border: 0");
    expect(css).toContain("background: transparent");
    expect(css).toContain("opacity: 0.75");
    expect(css).not.toMatch(/\\.backButton:hover\\s*\\{[^}]*border(?:-color)?:/s);
    expect(css).toContain("var(--mg-accent-soft-fg)");
    expect(navigation.indexOf("styles.sectionContext")).toBeLessThan(navigation.indexOf("styles.desktopNav"));
  });

  it("retire uniquement les deux textes informatifs ciblés", () => {
    expect(dashboard).not.toContain("Les flux portent sur les 100 derniers mouvements chargés");
    expect(dashboard).not.toContain("Les transferts internes peuvent apparaître");
    expect(page).not.toContain("Les soldes de comptes sont consultables dans Comptes");
  });
});
