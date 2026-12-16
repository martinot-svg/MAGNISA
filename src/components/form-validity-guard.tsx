"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Compare live form controls with their initial DOM values. This is a navigation
 * safeguard only; server actions remain responsible for validation and access.
 */
export function hasUnsavedFormChanges(root: ParentNode = document): boolean {
  for (const form of root.querySelectorAll<HTMLFormElement>("form")) {
    if (form.dataset.unsavedChanges === "ignore") continue;
    for (const control of Array.from(form.elements)) {
      if (!(control instanceof HTMLElement) || control.hasAttribute("data-unsaved-ignore")) continue;
      if (control instanceof HTMLInputElement) {
        if (control.type === "file" && Boolean(control.files?.length)) return true;
        if (["button", "submit", "reset", "hidden"].includes(control.type)) continue;
        if (control.type === "checkbox" || control.type === "radio") {
          if (control.checked !== control.defaultChecked) return true;
        } else if (control.value !== control.defaultValue) return true;
      } else if (control instanceof HTMLTextAreaElement) {
        if (control.value !== control.defaultValue) return true;
      } else if (control instanceof HTMLSelectElement) {
        if (Array.from(control.options).some(option => option.selected !== option.defaultSelected)) return true;
      }
    }
  }
  return false;
}

export function confirmUnsavedChangesBeforeNavigation(): boolean {
  return !hasUnsavedFormChanges() || window.confirm(
    "Des modifications ne sont pas enregistrées. Quitter cette page sans enregistrer ?",
  );
}

/** Global validation feedback and unsaved-change navigation protection. */
export function FormValidityGuard(): null {
  const pathname = usePathname();

  useEffect(() => {
    let lastKnownUrl = window.location.href;

    const syncForm = (form: HTMLFormElement) => {
      const submitters = form.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        'button[type="submit"], button:not([type]), input[type="submit"]',
      );
      for (const submitter of submitters) {
        if (form.noValidate || submitter.formNoValidate) {
          if (submitter.dataset.validityDisabled === "true") {
            submitter.disabled = false;
            delete submitter.dataset.validityDisabled;
          }
          continue;
        }
        const valid = form.checkValidity();
        if (!valid && !submitter.disabled) {
          submitter.disabled = true;
          submitter.dataset.validityDisabled = "true";
        } else if (valid && submitter.dataset.validityDisabled === "true") {
          submitter.disabled = false;
          delete submitter.dataset.validityDisabled;
        }
      }
    };

    const syncFromEvent = (event: Event) => {
      const target = event.target;
      if (target instanceof Element) {
        const form = target.closest("form");
        if (form instanceof HTMLFormElement) syncForm(form);
      }
    };

    const onReset = (event: Event) => {
      const form = event.target;
      if (form instanceof HTMLFormElement) queueMicrotask(() => syncForm(form));
    };

    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download") || link.target === "_blank" || link.dataset.unsavedIgnore === "true") return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.href === window.location.href) return;
      if (!confirmUnsavedChangesBeforeNavigation()) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedFormChanges()) return;
      event.preventDefault();
      event.returnValue = "";
    };

    // popstate cannot be cancelled by the browser. Restore the previous URL and
    // stop Next.js' later listener when the user rejects the confirmation.
    const onPopState = (event: PopStateEvent) => {
      if (hasUnsavedFormChanges() && !window.confirm(
        "Des modifications ne sont pas enregistrées. Quitter cette page sans enregistrer ?",
      )) {
        event.stopImmediatePropagation();
        window.history.pushState(window.history.state, "", lastKnownUrl);
        return;
      }
      lastKnownUrl = window.location.href;
    };

    document.addEventListener("input", syncFromEvent, true);
    document.addEventListener("change", syncFromEvent, true);
    document.addEventListener("reset", onReset, true);
    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState, true);
    // Publish readiness only after every guard listener is attached. The CI
    // browser waits for this marker before attempting the first navigation.
    document.documentElement.dataset.formNavigationGuard = "ready";

    return () => {
      document.removeEventListener("input", syncFromEvent, true);
      document.removeEventListener("change", syncFromEvent, true);
      document.removeEventListener("reset", onReset, true);
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState, true);
      delete document.documentElement.dataset.formNavigationGuard;
    };
  }, [pathname]);

  return null;
}
