"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./treasury-dashboard-chart.module.css";

type ChartType = "line" | "bars" | "donut";
type TrendPoint = { label: string; inflows: number; outflows: number };
type ActivityItem = {
  id: string;
  date: string;
  description: string;
  reference: string;
  amount: number;
  currency: string;
};

type Props = {
  active: number;
  total: number;
  balance: number;
  inflows: number;
  outflows: number;
  currency: string;
  trend: TrendPoint[];
  activity: ActivityItem[];
};

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "MGA" ? 0 : 2,
  }).format(amount);
}

function TreasuryTrend({ type, data, currency }: { type: ChartType; data: TrendPoint[]; currency: string }) {
  if (!data.length) {
    return <p className={styles.empty}>Aucun mouvement daté disponible pour représenter une tendance.</p>;
  }

  const maximum = Math.max(1, ...data.flatMap((item) => [item.inflows, item.outflows]));
  if (type === "bars") {
    return (
      <div className={styles.barChart} style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }} role="img" aria-label="Comparaison des entrées et sorties par date">
        {data.map((item) => (
          <div className={styles.barGroup} key={item.label}>
            <div className={styles.barPair}>
              <span className={styles.inflowBar} style={{ height: `${Math.max(2, item.inflows / maximum * 100)}%` }} />
              <span className={styles.outflowBar} style={{ height: `${Math.max(2, item.outflows / maximum * 100)}%` }} />
            </div>
            <span className={styles.axisLabel}>{item.label}</span>
          </div>
        ))}
      </div>
    );
  }

  if (type === "donut") {
    const inflowTotal = data.reduce((sum, item) => sum + item.inflows, 0);
    const outflowTotal = data.reduce((sum, item) => sum + item.outflows, 0);
    const total = inflowTotal + outflowTotal;
    const circumference = 2 * Math.PI * 34;
    const inflowLength = total ? inflowTotal / total * circumference : 0;
    const outflowLength = total ? outflowTotal / total * circumference : 0;
    return (
      <div className={styles.donutLayout}>
        <svg className={styles.donut} viewBox="0 0 100 100" role="img" aria-label="Répartition des entrées et sorties">
          <circle cx="50" cy="50" r="34" className={styles.donutTrack} />
          {total > 0 && <>
            <circle cx="50" cy="50" r="34" className={styles.inflowStroke}
              strokeDasharray={`${inflowLength} ${circumference - inflowLength}`} transform="rotate(-90 50 50)" />
            <circle cx="50" cy="50" r="34" className={styles.outflowStroke}
              strokeDasharray={`${outflowLength} ${circumference - outflowLength}`}
              strokeDashoffset={-inflowLength} transform="rotate(-90 50 50)" />
          </>}
          <text x="50" y="47" className={styles.donutValue}>{total ? "100 %" : "—"}</text>
          <text x="50" y="59" className={styles.donutCaption}>des flux</text>
        </svg>
        <div className={styles.legend}>
          <span><i className={styles.inflowDot} /> Entrées <strong>{formatMoney(inflowTotal, currency)}</strong></span>
          <span><i className={styles.outflowDot} /> Sorties <strong>{formatMoney(outflowTotal, currency)}</strong></span>
        </div>
      </div>
    );
  }

  const points = data.map((item, index) => {
    const x = data.length === 1 ? 50 : 6 + index * 88 / (data.length - 1);
    return {
      x,
      inflowY: 86 - item.inflows / maximum * 70,
      outflowY: 86 - item.outflows / maximum * 70,
    };
  });
  const pathFor = (key: "inflowY" | "outflowY") => points
    .map((point, index) => `${index ? "L" : "M"} ${point.x} ${point[key]}`).join(" ");
  return (
    <>
      <svg className={styles.lineChart} viewBox="0 0 100 100" preserveAspectRatio="none"
        role="img" aria-label="Évolution des entrées et sorties par date">
        <path d="M6 16 H94 M6 51 H94 M6 86 H94" className={styles.gridLine} />
        <path d={pathFor("inflowY")} className={styles.inflowLine} />
        <path d={pathFor("outflowY")} className={styles.outflowLine} />
        {points.map((point, index) => <g key={data[index].label}>
          <circle cx={point.x} cy={point.inflowY} r="1.8" className={styles.inflowPoint} />
          <circle cx={point.x} cy={point.outflowY} r="1.8" className={styles.outflowPoint} />
        </g>)}
      </svg>
      <div className={styles.axisLabels} style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }}>
        {data.map((item) => <span key={item.label}>{item.label}</span>)}
      </div>
    </>
  );
}

export function TreasuryDashboardChart({ active, total, balance, inflows, outflows, currency, trend, activity }: Props) {
  const [chartType, setChartType] = useState<ChartType>("line");
  const [showActivity, setShowActivity] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [activityFontSize, setActivityFontSize] = useState(10);
  const activityTableRef = useRef<HTMLTableElement | null>(null);
  const inactive = Math.max(0, total - active);
  const cards = [
    { label: "Comptes actifs", value: `${active} / ${total}`, detail: `${inactive} inactif(s)`, kind: "accounts" },
    { label: "Solde disponible", value: formatMoney(balance, currency), detail: "Comptes actifs · devise de référence", kind: "balance" },
    { label: "Entrées récentes", value: formatMoney(inflows, currency), detail: "Mouvements hors transferts internes", kind: "inflows" },
    { label: "Sorties récentes", value: formatMoney(outflows, currency), detail: "Mouvements hors transferts internes", kind: "outflows" },
  ];

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("magnisa:treasury-dashboard-options");
      if (!saved) return;
      const parsed = JSON.parse(saved) as { chartType?: ChartType; showActivity?: boolean };
      if (parsed.chartType === "line" || parsed.chartType === "bars" || parsed.chartType === "donut") setChartType(parsed.chartType);
      if (typeof parsed.showActivity === "boolean") setShowActivity(parsed.showActivity);
    } catch {
      // A preference failure must never prevent the financial dashboard from rendering.
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem("magnisa:treasury-dashboard-options", JSON.stringify({ chartType, showActivity }));
    } catch {
      // Storage can be unavailable in private or restricted browsing contexts.
    }
  }, [chartType, showActivity]);


  useEffect(() => {
    const table = activityTableRef.current;
    const wrapper = table?.parentElement;
    if (!table || !wrapper || !activity.length) return;

    let frame = 0;
    const measureAndFit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const context = document.createElement("canvas").getContext("2d");
        if (!context) return;

        const baseSize = 10;
        let scale = 1;
        const cells = Array.from(table.querySelectorAll<HTMLElement>("th, td"));

        for (const cell of cells) {
          const style = window.getComputedStyle(cell);
          const available = cell.clientWidth
            - Number.parseFloat(style.paddingLeft || "0")
            - Number.parseFloat(style.paddingRight || "0");
          if (available <= 0) continue;

          const textElements = cell.children.length
            ? Array.from(cell.children).filter((element) => element.textContent?.trim())
            : [cell];
          for (const element of textElements) {
            const elementStyle = window.getComputedStyle(element);
            const text = (element.textContent || "").trim();
            if (!text) continue;
            context.font = `${elementStyle.fontWeight} ${baseSize}px ${elementStyle.fontFamily}`;
            const measured = context.measureText(text).width;
            if (measured > available) scale = Math.min(scale, available / measured);
          }
        }

        const nextSize = Math.max(2, Math.min(baseSize, baseSize * scale));
        setActivityFontSize((current) => Math.abs(current - nextSize) > 0.05 ? nextSize : current);
      });
    };

    measureAndFit();
    const observer = new ResizeObserver(measureAndFit);
    observer.observe(wrapper);
    observer.observe(table);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activity, showActivity]);

  const hasActivity = activity.length > 0;
  const chartDescription = useMemo(() => ({
    line: "Courbes",
    bars: "Barres",
    donut: "Graphique circulaire",
  }[chartType]), [chartType]);

  return (
    <section className={styles.dashboard} aria-label="Tableau de bord de trésorerie">
      <div className={styles.dashboardToolbar}>
        <div className={styles.metrics}>
          {cards.map((card) => (
            <article className={styles.metricCard} key={card.kind}>
              <span className={styles.label}>{card.label}</span>
              <strong className={styles.value}>{card.value}</strong>
              <span className={styles.detail}>{card.detail}</span>
            </article>
          ))}
        </div>
        <div className={styles.optionsWrap}>
          <button type="button" className={styles.optionsButton} aria-expanded={optionsOpen}
            aria-controls="treasury-dashboard-options" onClick={() => setOptionsOpen((value) => !value)}>
            Options
          </button>
          {optionsOpen && (
            <div className={styles.optionsPanel} id="treasury-dashboard-options">
              <label className={styles.activityToggle}>
                <input type="checkbox" checked={showActivity} onChange={(event) => setShowActivity(event.target.checked)} />
                Afficher l’activité récente
              </label>
              <fieldset className={styles.chartChoices}>
                <legend>Représentation graphique</legend>
                <label><input type="radio" name="treasury-chart-type" value="line" checked={chartType === "line"} onChange={() => setChartType("line")} /> Courbes</label>
                <label><input type="radio" name="treasury-chart-type" value="bars" checked={chartType === "bars"} onChange={() => setChartType("bars")} /> Barres</label>
                <label><input type="radio" name="treasury-chart-type" value="donut" checked={chartType === "donut"} onChange={() => setChartType("donut")} /> Graphiques circulaires</label>
              </fieldset>
            </div>
          )}
        </div>
      </div>

      <div className={styles.contentGrid}>
        <article className={styles.chartCard}>
          <div className={styles.cardHeading}>
            <div><h3>Évolution des flux</h3><p>Entrées et sorties issues des mouvements réels chargés</p></div>
            <span className={styles.chartMode}>{chartDescription}</span>
          </div>
          <TreasuryTrend type={chartType} data={trend} currency={currency} />
          <div className={styles.chartLegend}>
            <span><i className={styles.inflowDot} /> Entrées</span>
            <span><i className={styles.outflowDot} /> Sorties</span>
          </div>
        </article>

        {showActivity && (
          <article className={styles.activityCard}>
            <div className={styles.cardHeading}>
              <div><h3>Activité récente</h3><p>Dernières opérations enregistrées</p></div>
              <span className={styles.activityCount}>{activity.length}</span>
            </div>
            {!hasActivity ? <p className={styles.empty}>Aucun mouvement réel enregistré.</p> : (
              <div className={styles.activityTableWrap}>
                <table
                  ref={activityTableRef}
                  className={styles.activityTable}
                  style={{ "--activity-table-font-size": `${activityFontSize}px` } as React.CSSProperties}
                >
                  <thead><tr><th>Date</th><th>Opération</th><th>Montant</th></tr></thead>
                  <tbody>{activity.map((item) => (
                    <tr key={item.id}>
                      <td data-label="Date">{item.date}</td>
                      <td data-label="Opération"><span className={styles.operationName}>{item.description}</span>{item.reference && <small>{item.reference}</small>}</td>
                      <td data-label="Montant" className={styles.amount}>
                        {formatMoney(item.amount, item.currency)}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </article>
        )}
      </div>
    </section>
  );
}
