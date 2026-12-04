import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA appearance modes", () => {
  const toggle = readFileSync("src/components/theme-toggle.tsx", "utf8");
  const layout = readFileSync("src/app/layout.tsx", "utf8");
  const theme = readFileSync("src/app/magnisa-theme.css", "utf8");
  const tokens = readFileSync("src/app/magnisa.tokens.css", "utf8");

  it("supports explicit light, dark and system modes", () => {
    expect(toggle).toContain('type ThemeMode = "light" | "dark" | "system"');
    expect(toggle).toContain('mode === "system" ? "dark" : mode === "dark" ? "light" : "system"');
    expect(toggle).toContain('localStorage.setItem(STORAGE_KEY, next)');
    expect(toggle).toContain('media.addEventListener("change", onSystemChange)');
  });

  it("restores the saved preference before the first hydrated render", () => {
    expect(layout).toContain('strategy="beforeInteractive"');
    expect(layout).toContain('localStorage.getItem(key)');
    expect(layout).toContain('root.dataset.theme=mode');
    expect(layout).toContain('suppressHydrationWarning');
  });

  it("keeps dark surfaces and readable controls on public and authentication screens", () => {
    expect(theme).toContain(':root[data-theme="dark"] .auth');
    expect(theme).toContain(':root[data-theme="dark"] .publicHeader');
    expect(theme).toContain(':root:not([data-theme]) .auth');
    expect(theme).toContain('var(--mg-bg-surface-subtle)');
    expect(theme).toContain('var(--mg-text-primary)');
  });

  it("uses the canonical semantic dark tokens", () => {
    expect(tokens).toContain('[data-theme="dark"]');
    expect(tokens).toContain('--mg-bg-canvas: #121217');
    expect(tokens).toContain('--mg-bg-surface: #1D1D26');
    expect(tokens).toContain('--mg-text-primary: #F9F9FB');
  });
});
