"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

type MetricName = "LCP" | "INP" | "CLS";
type Rating = "good" | "needs-improvement" | "poor";
type Metric = {
  route_group: "dashboard" | "finance" | "sales" | "hr" | "projects" | "settings" | "other";
  device_class: "mobile" | "tablet" | "desktop";
  metric_name: MetricName;
  metric_value: number;
  metric_rating: Rating;
  navigation_type: "navigate" | "reload" | "back_forward" | "prerender";
};

function routeGroup(pathname: string): Metric["route_group"] {
  if (/dashboard|tableau-de-bord/.test(pathname)) return "dashboard";
  if (/finance|tresorerie|comptabilite|factures/.test(pathname)) return "finance";
  if (/vente|commercial|clients|devis/.test(pathname)) return "sales";
  if (/rh|paie|employ/.test(pathname)) return "hr";
  if (/projet/.test(pathname)) return "projects";
  if (/parametre|settings/.test(pathname)) return "settings";
  return "other";
}

function rating(name: MetricName, value: number): Rating {
  if (name === "LCP") return value <= 2500 ? "good" : value <= 4000 ? "needs-improvement" : "poor";
  if (name === "INP") return value <= 200 ? "good" : value <= 500 ? "needs-improvement" : "poor";
  return value <= 0.1 ? "good" : value <= 0.25 ? "needs-improvement" : "poor";
}

export function WebVitals() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined" || !("PerformanceObserver" in window)) return;

    const route_group = routeGroup(pathname || "/");
    const width = window.innerWidth;
    const device_class: Metric["device_class"] = width < 768 ? "mobile" : width < 1024 ? "tablet" : "desktop";
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const navigation_type = nav?.type === "reload" || nav?.type === "back_forward" ? nav.type : "navigate";
    const values = new Map<MetricName, number>();
    const interactions = new Map<number, number>();
    let clsValue = 0;
    let clsSessionValue = 0;
    let clsSessionStart = 0;
    let clsSessionLast = 0;
    let flushed = false;
    const observers: PerformanceObserver[] = [];

    const observe = (type: string, callback: (entries: PerformanceEntry[]) => void, options?: PerformanceObserverInit) => {
      try {
        const observer = new PerformanceObserver((list) => callback(list.getEntries()));
        observer.observe({ type, buffered: true, ...options });
        observers.push(observer);
      } catch {
        // Unsupported entry types are omitted; no synthetic metric is created.
      }
    };

    observe("largest-contentful-paint", (entries) => {
      for (const entry of entries) values.set("LCP", entry.startTime);
    });

    observe("layout-shift", (entries) => {
      for (const entry of entries as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (entry.hadRecentInput) continue;
        const now = entry.startTime;
        if (clsSessionStart === 0 || now - clsSessionLast > 1000 || now - clsSessionStart > 5000) {
          clsSessionValue = entry.value;
          clsSessionStart = now;
        } else {
          clsSessionValue += entry.value;
        }
        clsSessionLast = now;
        clsValue = Math.max(clsValue, clsSessionValue);
      }
      values.set("CLS", clsValue);
    });

    observe("event", (entries) => {
      for (const entry of entries as (PerformanceEntry & { interactionId?: number; duration: number })[]) {
        if (!entry.interactionId) continue;
        interactions.set(entry.interactionId, Math.max(interactions.get(entry.interactionId) || 0, entry.duration));
      }
      const ordered = [...interactions.values()].sort((a, b) => b - a);
      if (ordered.length) values.set("INP", ordered[Math.min(ordered.length - 1, Math.floor(ordered.length / 50))]);
    }, { durationThreshold: 40 } as PerformanceObserverInit & { durationThreshold: number });

    const flush = () => {
      if (flushed) return;
      flushed = true;
      const metrics = (["LCP", "INP", "CLS"] as const).flatMap((name) => {
        const value = values.get(name);
        if (value === undefined || !Number.isFinite(value)) return [];
        return [{
          route_group,
          device_class,
          metric_name: name,
          metric_value: Number(value.toFixed(4)),
          metric_rating: rating(name, value),
          navigation_type,
        }];
      });
      if (!metrics.length) return;
      const body = JSON.stringify({ metrics });
      const blob = new Blob([body], { type: "application/json" });
      if (!navigator.sendBeacon?.("/api/performance/rum", blob)) {
        void fetch("/api/performance/rum", {
          method: "POST",
          body,
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          keepalive: true,
        }).catch(() => undefined);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush, { once: true });

    return () => {
      flush();
      observers.forEach((observer) => observer.disconnect());
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [pathname]);

  return null;
}
