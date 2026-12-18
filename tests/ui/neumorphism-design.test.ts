import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const contrast = (foreground: string, background: string) => {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map((pos) => parseInt(hex.slice(pos, pos + 2), 16) / 255);
    const linear = channels.map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
};

const tokens = read("src/app/magnisa.tokens.css");
const scopedToken = (scope: string, name: string) => {
  const start = tokens.indexOf(scope);
  if (start < 0) throw new Error(`Token scope not found: ${scope}`);
  const end = tokens.indexOf("}", start);
  const block = tokens.slice(start, end);
  const match = block.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`));
  if (!match) throw new Error(`Token not found: ${name} in ${scope}`);
  return match[1].toUpperCase();
};

describe("MAGNISA Design System", () => {
  const shell = read("src/components/app-workspace.tsx");
  const appCss = read("src/app/magnisa-neumorphism.css");
  const layout = read("src/app/layout.tsx");

  it("loads canonical tokens before application style layers", () => {
    const tokenImport = layout.indexOf('import "./magnisa.tokens.css";');
    const globalImport = layout.indexOf('import "./globals.css";');
    const componentImport = layout.indexOf('import "./magnisa-ds.css";');
    expect(tokenImport).toBeGreaterThanOrEqual(0);
    expect(globalImport).toBeGreaterThan(tokenImport);
    expect(componentImport).toBeGreaterThan(globalImport);
  });

  it("uses the official logo palette anchors", () => {
    const anchors: Record<string, string> = {
      "--mg-logo-cyan": "#00D2FB",
      "--mg-logo-azure": "#0187FB",
      "--mg-logo-blue": "#0156F5",
      "--mg-logo-indigo": "#3530F0",
      "--mg-logo-violet": "#9021F8",
      "--mg-logo-magenta": "#B71EFA",
    };
    for (const [name, value] of Object.entries(anchors)) {
      expect(tokens).toContain(`${name}: ${value};`);
    }
  });

  it("provides the canonical semantic tokens for the light theme", () => {
    const semantic = [
      "--mg-bg-canvas",
      "--mg-bg-surface",
      "--mg-border-default",
      "--mg-text-primary",
      "--mg-text-secondary",
      "--mg-action-primary-bg",
      "--mg-action-primary-text",
      "--mg-nav-bg",
      "--mg-status-success-bg",
      "--mg-status-warning-bg",
      "--mg-status-danger-bg",
      "--mg-chart-1",
    ];
    for (const name of semantic) {
      expect(tokens).toContain(`${name}:`);
    }
    expect(tokens).toContain(":root {");
    expect(tokens).toContain('[data-theme="dark"] {');
    expect(tokens).toContain("@media (prefers-color-scheme: dark)");
    expect(tokens).toContain("color-scheme: light;");
    expect(tokens).toContain("color-scheme: dark;");
  });

  it("keeps semantic text, navigation and statuses accessible in the dark theme", () => {
    const scope = '[data-theme="dark"]';
    const surface = scopedToken(scope, "--mg-bg-surface");
    for (const token of ["--mg-text-primary", "--mg-text-secondary", "--mg-text-muted", "--mg-text-link"]) {
      expect(contrast(scopedToken(scope, token), surface)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(
      scopedToken(scope, "--mg-nav-item-fg"),
      scopedToken(scope, "--mg-nav-bg"),
    )).toBeGreaterThanOrEqual(4.5);
    expect(contrast(
      scopedToken(scope, "--mg-nav-item-active-fg"),
      scopedToken(scope, "--mg-nav-item-active-bg"),
    )).toBeGreaterThanOrEqual(4.5);
    for (const status of ["success", "warning", "danger"]) {
      expect(contrast(
        scopedToken(scope, `--mg-status-${status}-fg`),
        scopedToken(scope, `--mg-status-${status}-bg`),
      )).toBeGreaterThanOrEqual(4.5);
    }
    const themeCss = read("src/app/magnisa-theme.css");
    expect(themeCss).toContain("--mg-text-placeholder: var(--mg-text-muted);");
  });

  it("keeps semantic text and primary-action contrast at WCAG AA in the light theme", () => {
    for (const scope of [":root {"]) {
      expect(contrast(
        scopedToken(scope, "--mg-text-primary"),
        scopedToken(scope, "--mg-bg-surface"),
      )).toBeGreaterThanOrEqual(4.5);
      expect(contrast(
        scopedToken(scope, "--mg-text-secondary"),
        scopedToken(scope, "--mg-bg-surface"),
      )).toBeGreaterThanOrEqual(4.5);
      for (const textToken of ["--mg-text-muted", "--mg-text-link"]) {
        expect(contrast(
          scopedToken(scope, textToken),
          scopedToken(scope, "--mg-bg-surface"),
        )).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(
        scopedToken(scope, "--mg-nav-item-fg"),
        scopedToken(scope, "--mg-nav-bg"),
      )).toBeGreaterThanOrEqual(4.5);
      expect(contrast(
        scopedToken(scope, "--mg-nav-item-active-fg"),
        scopedToken(scope, "--mg-nav-item-active-bg"),
      )).toBeGreaterThanOrEqual(4.5);
      expect(contrast(
        scopedToken(scope, "--mg-action-primary-text"),
        scopedToken(scope, "--mg-action-primary-bg"),
      )).toBeGreaterThanOrEqual(4.5);
      for (const status of ["success", "warning", "danger"]) {
        expect(contrast(
          scopedToken(scope, `--mg-status-${status}-fg`),
          scopedToken(scope, `--mg-status-${status}-bg`),
        )).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("preserves accessible responsive navigation", () => {
    expect(shell).toContain('event.key === "Escape"');
    expect(shell).toContain('aria-current={active ? "page" : undefined}');
    expect(shell).toContain('inert={!open && (narrow || !hydrated)}');
    expect(shell).toContain('setHydrated(true)');
    expect(appCss).toContain("max-width:1023px");
    expect(appCss).toContain("max-width:620px");
  });

  it("supports the official automatic, light and dark workspace themes", () => {
    const themeCss = read("src/app/magnisa-theme.css");
    const themeToggle = read("src/components/theme-toggle.tsx");
    const designCss = read("src/app/magnisa-ds.css");
    const shellCss = read("src/app/magnisa-neumorphism.css");
    const globalCss = read("src/app/globals.css");
    const dashboardCss = globalCss.slice(globalCss.indexOf("/* MAGNISA dashboard and financial tracking"), globalCss.indexOf("/* Keep invalid form submissions"));
    const notifications = read("src/components/notification-bell.tsx");
    const modalFrame = read("src/components/modal-frame.tsx");
    const magniboxCss = read("src/app/(app)/orbit/magnibox/magnibox.css");
    const landingCss = read("src/app/premium-v2.css") + read("src/app/signature.css") + read("src/app/landing-motion.css");
    expect(shell).toContain("ThemeToggle");
    expect(shell).toContain('className="mg-topbar-title mg-topbar-title-module"');
    expect(shell).toContain("<h1>{currentModuleTitle}</h1>");
    expect(shell).not.toContain('className="mg-topbar-brand"');
    expect(shellCss).toContain("grid-template-columns:240px minmax(0,1fr)");
    expect(shellCss).toContain("grid-template-columns:72px minmax(0,1fr)");
    expect(shellCss).toContain("min-height:64px");
    expect(shellCss).toContain("top:64px;bottom:0;left:240px;");
    expect(shellCss).toContain("{left:72px;max-width:calc(100vw - 72px)}");
    expect(shellCss).toContain("--mg-active:var(--mg-action-primary-bg);");
    expect(shellCss).not.toContain("--mg-active:var(--mg-gradient-brand-deep);");
    expect(themeToggle).toContain("prefers-color-scheme: dark");
    expect(themeToggle).toContain("localStorage");
    expect(themeToggle).toContain('"system"');
    expect(themeToggle).toContain('modeRef.current === "system"');
    expect(layout).toContain('id="magnisa-theme-bootstrap"');
    expect(layout).toContain('strategy="beforeInteractive"');
    expect(themeCss).toContain(':root[data-theme="dark"]');
    expect(themeCss).toContain(":root:not([data-theme])");
    expect(themeCss).toContain("prefers-color-scheme: dark");
    expect(tokens).toContain('[data-theme="dark"] {');
    expect(tokens).toContain("@media (prefers-color-scheme: dark)");
    expect(tokens).toContain("color-scheme: light;");
    expect(themeCss).toContain("var(--mg-text-primary)");
    expect(notifications).toContain("var(--mg-status-danger-solid)");
    expect(notifications).toContain("var(--mg-status-warning-fg)");
    expect(notifications).not.toMatch(/#[0-9a-fA-F]{3,8}|rgba?\(/);
    expect(modalFrame).toContain("var(--mg-bg-overlay)");
    expect(modalFrame).toContain("var(--mg-shadow-popover)");
    expect(modalFrame).not.toMatch(/#[0-9a-fA-F]{3,8}|rgba?\(/);
    expect(magniboxCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    for (const legacyColor of ["#1663FF", "#18C9F5", "#7948F5", "#714BFF", "#D93CFF"]) {
      expect(landingCss).not.toContain(legacyColor);
    }
    expect(landingCss).toContain("var(--mg-action-primary-bg)");
    expect(landingCss).toContain("var(--mg-action-accent-bg)");
    expect(themeCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(globalCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(designCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(shellCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    for (const stylesheet of [designCss, shellCss, globalCss, themeCss, landingCss, magniboxCss]) {
      expect(stylesheet).not.toMatch(/var\(--mg-(?:blue|neutral|violet|indigo|magenta|cyan)-/);
      expect(stylesheet).not.toMatch(/rgba?\(/);
    }
    expect(shellCss).toContain("--mg-gradient:var(--mg-gradient-brand)");
    expect(globalCss).toContain("--blue:var(--mg-action-primary-bg)");
    expect(dashboardCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(dashboardCss).toContain("var(--mg-chart-1)");
    expect(dashboardCss).toContain("var(--mg-status-success-solid)");
  });

  it("loads theme overrides after the legacy application layers", () => {
    const themeImport = layout.indexOf('import "./magnisa-theme.css";');
    const neumorphismImport = layout.indexOf('import "./magnisa-neumorphism.css";');
    expect(neumorphismImport).toBeGreaterThanOrEqual(0);
    expect(themeImport).toBeGreaterThan(neumorphismImport);
  });


  it("keeps mobile navigation and profile controls above the 44px touch-target minimum", () => {
    const mobileProfileRule = appCss.match(/@media\(max-width:640px\)\s*\{[\s\S]*?\.mg-profile-trigger\s*\{([^}]*)\}/);
    expect(mobileProfileRule?.[1]).toMatch(/min-height:\s*44px/);
    expect(appCss).toMatch(/\.mg-mobile-floating-nav>a,\.mg-app \.mg-mobile-floating-nav>button\s*\{[^}]*min-height:\s*52px/s);
    expect(appCss).toContain("env(safe-area-inset-bottom");
  });

  it("uses reduced-motion-aware transitions", () => {
    expect(shell).toContain('from "motion/react"');
    expect(shell).toContain('reducedMotion="user"');
    expect(appCss).toContain("prefers-reduced-motion:reduce");
    expect(read("src/components/modal-frame.tsx")).toContain("useReducedMotion");
  });
});
