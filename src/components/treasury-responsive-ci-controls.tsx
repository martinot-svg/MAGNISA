"use client";

import { useState } from "react";

export function TreasuryResponsiveCiControls() {
  const [expanded, setExpanded] = useState(false);
  const [chart, setChart] = useState("line");
  const [activity, setActivity] = useState(true);
  const labels: Record<string, string> = {
    bars: "Barres",
    donut: "Graphique circulaire",
    line: "Ligne",
  };

  return (
    <div>
      <p>Données fictives de démonstration — aucune donnée financière réelle.</p>
      <button type="button" aria-controls="treasury-dashboard-options" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>
        Options du tableau de bord
      </button>
      <div id="treasury-dashboard-options" hidden={!expanded}>
        {(["bars", "donut", "line"] as const).map(value => (
          <label key={value}>
            <input type="radio" name="treasury-chart-type" value={value}
              checked={chart === value} onChange={() => setChart(value)} />
            {labels[value]}
          </label>
        ))}
        <span className="chartMode">{labels[chart]}</span>
        <label>
          <input type="checkbox" checked={activity}
            onChange={event => setActivity(event.target.checked)} />
          Afficher l’activité récente
        </label>
      </div>
      {activity && <div className="activityCard">Activités fictives activées</div>}
    </div>
  );
}
