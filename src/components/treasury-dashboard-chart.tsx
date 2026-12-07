"use client";

import styles from "./treasury-dashboard-chart.module.css";

type Props = {
  active: number;
  total: number;
  inflows: number;
  outflows: number;
  currency: string;
};

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "MGA" ? 0 : 2,
  }).format(amount);
}

export function TreasuryDashboardChart({ active, total, inflows, outflows, currency }: Props) {
  const inactive = Math.max(0, total - active);
  const maxFlow = Math.max(1, inflows, outflows);
  const cards: { label: string; value: string; detail: string; kind: string; ratio?: number }[] = [
    { label: "Comptes actifs", value: `${active} / ${total}`, detail: `${inactive} inactif(s)`, kind: "accounts" },
    { label: "Comptes enregistrés", value: String(total), detail: "Tous types de comptes", kind: "total" },
    { label: "Entrées récentes", value: formatMoney(inflows, currency), detail: "100 derniers mouvements chargés", kind: "inflows", ratio: inflows / maxFlow },
    { label: "Sorties récentes", value: formatMoney(outflows, currency), detail: "100 derniers mouvements chargés", kind: "outflows", ratio: outflows / maxFlow },
  ];

  return (
    <section className={styles.dashboard} aria-label="Indicateurs de trésorerie">
      <div className={styles.grid}>
        {cards.map((card) => (
          <article className={styles.metricCard} key={card.kind}>
            <span className={styles.label}>{card.label}</span>
            <strong className={styles.value}>{card.value}</strong>
            <span className={styles.detail}>{card.detail}</span>
            {card.ratio !== undefined && (
              <div className={styles.track} role="img" aria-label={`${card.label}: ${Math.round(card.ratio * 100)} % du flux le plus élevé`}>
                <span className={styles.fill} style={{ width: `${Math.max(0, Math.min(100, card.ratio * 100))}%` }} />
              </div>
            )}
          </article>
        ))}
      </div>
      <p className={styles.note}>
        Les flux portent sur les 100 derniers mouvements chargés et la devise de l’organisation.
        Les transferts internes peuvent apparaître comme une entrée et une sortie distinctes.
      </p>
    </section>
  );
}
