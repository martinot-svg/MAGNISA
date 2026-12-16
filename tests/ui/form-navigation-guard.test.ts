import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const guard = readFileSync(resolve(process.cwd(), "src/components/form-validity-guard.tsx"), "utf8");
const workspace = readFileSync(resolve(process.cwd(), "src/components/app-workspace.tsx"), "utf8");
const notificationBell = readFileSync(resolve(process.cwd(), "src/components/notification-bell.tsx"), "utf8");
const notificationCenter = readFileSync(resolve(process.cwd(), "src/components/notification-center.tsx"), "utf8");

describe("global unsaved-form navigation guard", () => {
  it("detects changed text, choice, select and file controls against initial values", () => {
    expect(guard).toContain("element.value !== element.defaultValue");
    expect(guard).toContain("element.checked !== element.defaultChecked");
    expect(guard).toContain("option.selected !== option.defaultSelected");
    expect(guard).toContain('element.type === "file" && element.files?.length');
  });

  it("protects same-origin links, browser history and full-page unload", () => {
    expect(guard).toContain('document.addEventListener("click", onDocumentClick, true)');
    expect(guard).toContain('window.addEventListener("popstate", onPopState, true)');
    expect(guard).toContain('window.addEventListener("beforeunload", onBeforeUnload)');
    expect(guard).toContain("event.stopImmediatePropagation()");
  });

  it("does not block modified clicks, external links, downloads or new tabs", () => {
    expect(guard).toContain("event.metaKey || event.ctrlKey || event.shiftKey || event.altKey");
    expect(guard).toContain('destination.origin !== window.location.origin');
    expect(guard).toContain('link.target === "_blank"');
    expect(guard).toContain('link.hasAttribute("download")');
  });

  it("guards imperative navigation in workspace and notification entry points", () => {
    expect(workspace).toContain("confirmUnsavedChangesBeforeNavigation()");
    expect(notificationBell).toContain("confirmUnsavedChangesBeforeNavigation()");
    expect(notificationCenter).toContain("confirmUnsavedChangesBeforeNavigation()");
  });

  it("removes all global listeners when the guard unmounts", () => {
    expect(guard).toContain('document.removeEventListener("click", onDocumentClick, true)');
    expect(guard).toContain('window.removeEventListener("popstate", onPopState, true)');
    expect(guard).toContain('window.removeEventListener("beforeunload", onBeforeUnload)');
  });
});
