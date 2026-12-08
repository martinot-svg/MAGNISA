import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Trésorerie — navigation conforme au Design System", () => {
  const navigation = readFileSync(resolve(process.cwd(), "src/components/treasury-navigation.tsx"), "utf8");
  const styles = readFileSync(resolve(process.cwd(), "src/components/treasury-navigation.module.css"), "utf8");
  const dashboard = readFileSync(resolve(process.cwd(), "src/components/treasury-dashboard-chart.tsx"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "src/app/(app)/tresorerie/page.tsx"), "utf8");

  it("conserve les neuf espaces sous forme de cartes accessibles", () => {
    const ids = ["dashboard", "accounts", "receipts", "disbursements", "transfers", "reconciliation", "forecasts", "cashJournal", "reports"];
    for (const id of ids) expect(navigation).toContain(`id: "${id}"`);
    expect(navigation).toContain("aria-pressed={active === item.id}");
    expect(navigation).not.toContain("sectionPicker");
    expect(navigation).not.toContain("<select");
  });

  it("affiche les titres et descriptions sans troncature", () => {
    expect(styles).toContain("white-space: nowrap");
    expect(styles).toContain("text-overflow: clip");
    expect(styles).not.toContain("text-overflow: ellipsis");
    expect(styles).toContain("repeat(9, minmax(0, 1fr))");
    expect(styles).toContain("repeat(4, minmax(0, 1fr))");
    expect(styles).toContain("repeat(3, minmax(0, 1fr))");
  });

  it("retire uniquement les deux textes informatifs ciblés", () => {
    expect(dashboard).not.toContain("Les flux portent sur les 100 derniers mouvements chargés");
    expect(dashboard).not.toContain("Les transferts internes peuvent apparaître");
    expect(page).not.toContain("Les soldes de comptes sont consultables dans Comptes");
  });
});
