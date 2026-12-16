"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Detects meaningful edits against the controls' initial HTML values.
 * Server actions remain responsible for validating every field and permission.
 */
export function hasUnsavedFormChanges(root: ParentNode = document): boolean {
  const forms = root.querySelectorAll<HTMLFormElement>("form");
  for (const form of forms) {
    if (form.dataset.unsavedChanges === "ignore") continue;
    for (const element of Array.from(form.elements)) {
      if (!(element instanceof HTMLElement) || element.hasAttribute("data-unsaved-ignore")) continue;
      if (element instanceof HTMLInputElement) {
        if (element.type === "file" && element.files?.length) return true;
        if (["button", "submit", "reset", "hidden"].includes(element.type)) continue;
        if (element.type === "checkbox" || element.type === "radio") {
          if (element.checked !== element.defaultChecked) return true;
        } else if (element.value !== element.defaultValue) return true;
      } else if (element instanceof HTMLTextAreaElement) {
        if (element.value !== element.defaultValue) return true;
      } else if (element instanceof HTMLSelectElement) {
        if (Array.from(element.options).some((option) => option.selected !== option.defaultSelected)) return true;
      }
    }
  }
  return false;
}

/** Shared confirmation for imperative client-side navigation paths. */
export function confirmUnsavedChangesBeforeNavigation(): boolean {
  return !hasUnsavedFormChanges() || window.confirm(
    "Des modifications ne sont pas enregistrées. Quitter cette page sans enregistrer ?",
  );
}

/**
 * Keeps native form validation and protects dirty forms across App Router,
 * browser-history and full-page navigation without observing the whole DOM.
 */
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
      if (hasUnsavedFormChanges() && !window.confirm(
        "Des modifications ne sont pas enregistrées. Quitter cette page sans enregistrer ?",
      )) {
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

    return () => {
      document.removeEventListener("input", syncFromEvent, true);
      document.removeEventListener("change", syncFromEvent, true);
      document.removeEventListener("reset", onReset, true);
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState, true);
    };
  }, [pathname]);

  return null;
}
