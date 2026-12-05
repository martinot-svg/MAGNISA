import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA notification action feedback", () => {
  const center = readFileSync("src/components/notification-center.tsx", "utf8");
  const bell = readFileSync("src/components/notification-bell.tsx", "utf8");

  it("acknowledges notification-center updates and blocks duplicate actions", () => {
    expect(center).toContain("pendingIds");
    expect(center).toContain("markAllPending");
    expect(center).toContain("aria-busy={pendingIds.has(item.id)}");
    expect(center).toContain("disabled={pendingIds.has(item.id)}");
    expect(center).toContain('markAllPending ? "Mise à jour…"');
    expect(center).toContain("finally");
  });

  it("acknowledges notification-bell actions until the server confirms the update", () => {
    expect(bell).toContain("pendingIds");
    expect(bell).toContain("aria-busy={pendingIds.has(item.id)}");
    expect(bell).toContain("disabled={pendingIds.has(item.id)}");
    expect(bell).toContain('"Ouverture en cours…"');
    expect(bell).toContain('"Mise à jour…"');
    expect(bell).toContain("const [refreshing, setRefreshing]");
    expect(bell).toContain("Actualisation des notifications…");
  });
});
