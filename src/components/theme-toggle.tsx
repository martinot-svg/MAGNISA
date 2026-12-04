"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type ThemeMode = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "magnisa-theme";

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === "system") {
    root.removeAttribute("data-theme");
    root.style.colorScheme = getSystemTheme();
    return;
  }
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
}

function readStoredMode(): ThemeMode {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
}

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("system");
  const [resolved, setResolved] = useState<ResolvedTheme>("light");

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = (nextMode: ThemeMode) => {
      setMode(nextMode);
      setResolved(nextMode === "system" ? (media.matches ? "dark" : "light") : nextMode);
      applyTheme(nextMode);
    };

    sync(readStoredMode());

    const onSystemChange = () => {
      if (readStoredMode() === "system") {
        setResolved(media.matches ? "dark" : "light");
        applyTheme("system");
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) sync(readStoredMode());
    };

    media.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const cycleTheme = () => {
    const next: ThemeMode = mode === "system" ? "dark" : mode === "dark" ? "light" : "system";
    window.localStorage.setItem(STORAGE_KEY, next);
    setMode(next);
    const nextResolved = next === "system" ? getSystemTheme() : next;
    setResolved(nextResolved);
    applyTheme(next);
  };

  const nextLabel = mode === "system" ? "sombre" : mode === "dark" ? "clair" : "automatique";

  return (
    <button
      type="button"
      className="mg-icon-button mg-theme-toggle"
      onClick={cycleTheme}
      aria-label={`Passer au thème ${nextLabel}`}
      aria-pressed={resolved === "dark"}
      title={`Thème ${mode === "system" ? "automatique" : mode === "dark" ? "sombre" : "clair"} · actuellement ${resolved === "dark" ? "sombre" : "clair"}`}
    >
      {resolved === "dark" ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
    </button>
  );
}
