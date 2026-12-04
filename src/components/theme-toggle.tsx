"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type ThemeMode = "light" | "dark" | "system";

const STORAGE_KEY = "magnisa-theme";

function getSystemTheme(): "light" | "dark" {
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

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("system");
  const [resolved, setResolved] = useState<"light" | "dark">("light");

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const initial: ThemeMode = stored === "light" || stored === "dark" ? stored : "system";
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setResolved(initial === "system" ? (media.matches ? "dark" : "light") : initial);
    setMode(initial);
    sync();
    applyTheme(initial);
    const onSystemChange = () => {
      if (window.localStorage.getItem(STORAGE_KEY) === null) {
        setResolved(media.matches ? "dark" : "light");
        applyTheme("system");
      }
    };
    media.addEventListener("change", onSystemChange);
    return () => media.removeEventListener("change", onSystemChange);
  }, []);

  const toggle = () => {
    const next = resolved === "dark" ? "light" : "dark";
    window.localStorage.setItem(STORAGE_KEY, next);
    setMode(next);
    setResolved(next);
    applyTheme(next);
  };

  return (
    <button
      type="button"
      className="mg-icon-button mg-theme-toggle"
      onClick={toggle}
      aria-label={resolved === "dark" ? "Activer le thème clair" : "Activer le thème sombre"}
      aria-pressed={resolved === "dark"}
      title={mode === "system" ? `Thème système · ${resolved === "dark" ? "sombre" : "clair"}` : `Thème ${resolved === "dark" ? "sombre" : "clair"}`}
    >
      {resolved === "dark" ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
    </button>
  );
}
