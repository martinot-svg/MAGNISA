"use client";

import { useEffect, useState } from "react";

type MetricGroup = {
  metric_name: "LCP" | "INP" | "CLS";
  route_group: string;
  device_class: string;
  samples: number;
  p50: number;
  p75: number;
  p95: number;
};
type Summary = { days: number; groups: MetricGroup[] };

const labels: Record<string, string> = {
  dashboard: "Tableau de bord",
  finance: "Finance",
  sales: "Commercial",
  hr: "Ressources humaines",
  projects: "Projets",
  settings: "Paramètres",
  other: "Autres pages",
};

function formatMetric(name: MetricGroup["metric_name"], value: number) {
  return name === "CLS" ? value.toFixed(3) : `${Math.round(value)} ms`;
}

export function PerformanceVitalsPanel() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/performance/rum", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("RUM unavailable");
        return response.json() as Promise<Summary>;
      })
      .then((data) => { if (active) setSummary(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  return (
    <section className="card" aria-labelledby="magnisa-performance-vitals-title" style={{ marginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
        <div>
          <p className="eyebrow">OBSERVABILITÉ TERRAIN</p>
          <h2 id="magnisa-performance-vitals-title">Performance réelle des pages</h2>
          <p className="muted">Percentiles calculés sur les mesures anonymisées des 28 derniers jours.</p>
        </div>
        <span className="muted">LCP · INP · CLS</span>
      </div>
      {failed ? (
        <p role="status" className="muted">Les mesures de performance ne sont pas disponibles actuellement.</p>
      ) : !summary ? (
        <p role="status" className="muted">Chargement des mesures de performance…</p>
      ) : summary.groups.length === 0 ? (
        <p role="status" className="muted">Aucune mesure terrain disponible. Les premiers résultats apparaîtront après les visites et interactions réelles.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 520 }}>
            <thead><tr><th scope="col" style={{ textAlign: "left", padding: 8 }}>Indicateur / contexte</th><th scope="col" style={{ textAlign: "right", padding: 8 }}>Échantillons</th><th scope="col" style={{ textAlign: "right", padding: 8 }}>p50</th><th scope="col" style={{ textAlign: "right", padding: 8 }}>p75</th><th scope="col" style={{ textAlign: "right", padding: 8 }}>p95</th></tr></thead>
            <tbody>{summary.groups.map((group) => (
              <tr key={`${group.metric_name}-${group.route_group}-${group.device_class}`}>
                <th scope="row" style={{ textAlign: "left", padding: 8 }}>
                  {group.metric_name} · {labels[group.route_group] || group.route_group}
                  <span className="muted" style={{ display: "block", fontWeight: 400 }}>{group.device_class}</span>
                </th>
                <td style={{ textAlign: "right", padding: 8 }}>{group.samples}</td>
                <td style={{ textAlign: "right", padding: 8 }}>{formatMetric(group.metric_name, group.p50)}</td>
                <td style={{ textAlign: "right", padding: 8, fontWeight: 700 }}>{formatMetric(group.metric_name, group.p75)}</td>
                <td style={{ textAlign: "right", padding: 8 }}>{formatMetric(group.metric_name, group.p95)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
