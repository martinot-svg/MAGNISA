"use client";

import { useEffect, useRef, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type ThemeMode = "system" | "light" | "dark";

const STORAGE_KEY = "magnisa-theme";
const MODES: ThemeMode[] = ["system", "light", "dark"];

function isThemeMode(value: string | null): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

function applyTheme(mode: ThemeMode, media: MediaQueryList) {
  const root = document.documentElement;

  if (mode === "system") {
    root.removeAttribute("data-theme");
    root.style.colorScheme = media.matches ? "dark" : "light";
    return;
  }

  root.dataset.theme = mode;
  root.style.colorScheme = mode;
}

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("system");
  const modeRef = useRef<ThemeMode>("system");

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    let stored: string | null = null;

    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      // Le thème système reste disponible si le stockage local est inaccessible.
    }

    const initial: ThemeMode = isThemeMode(stored) ? stored : "system";
    modeRef.current = initial;
    setMode(initial);
    applyTheme(initial, media);

    const onSystemChange = () => {
      if (modeRef.current === "system") applyTheme("system", media);
    };

    media.addEventListener("change", onSystemChange);
    return () => media.removeEventListener("change", onSystemChange);
  }, []);

  const cycleTheme = () => {
    const currentIndex = MODES.indexOf(modeRef.current);
    const next = MODES[(currentIndex + 1) % MODES.length];
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    modeRef.current = next;
    setMode(next);

    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Le choix reste actif pour la session même si le stockage est indisponible.
    }

    applyTheme(next, media);
  };

  const label = mode === "system" ? "Automatique" : mode === "light" ? "Clair" : "Sombre";
  const Icon = mode === "system" ? Monitor : mode === "light" ? Sun : Moon;

  return (
    <button
      type="button"
      className="mg-icon-button mg-theme-toggle"
      onClick={cycleTheme}
      aria-label={`Thème ${label}. Cliquer pour passer au mode suivant.`}
      title={`Thème ${label} · cliquer pour changer`}
    >
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}
