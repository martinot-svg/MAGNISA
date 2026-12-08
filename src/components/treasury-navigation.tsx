"use client";

import { useState, type ReactNode } from "react";
import styles from "./treasury-navigation.module.css";

type Section =
  | "dashboard"
  | "accounts"
  | "receipts"
  | "disbursements"
  | "transfers"
  | "reconciliation"
  | "forecasts"
  | "cashJournal"
  | "reports";

type NavigationItem = {
  id: Section;
  title: string;
  description: string;
};

const items: NavigationItem[] = [
  { id: "dashboard", title: "Vue générale", description: "Soldes & flux" },
  { id: "accounts", title: "Comptes", description: "Banque, chèque, caisse & Mobile Money" },
  { id: "receipts", title: "Encaissements", description: "Entrées de fonds" },
  { id: "disbursements", title: "Décaissements", description: "Sorties de fonds" },
  { id: "transfers", title: "Transferts", description: "Mouvements internes" },
  { id: "reconciliation", title: "Rapprochements", description: "Relevés & contrôles" },
  { id: "forecasts", title: "Prévisions", description: "Flux & échéances" },
  { id: "cashJournal", title: "Journal", description: "Historique des opérations" },
  { id: "reports", title: "Rapports", description: "Analyses & synthèses" },
];

function TreasuryIcon({ name }: { name: Section }) {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
      <g fill="var(--mg-accent-soft-fg)">
        {name === "dashboard" && <>
          <rect x="2.5" y="2.5" width="8.5" height="8.5" rx="2" />
          <rect x="13" y="2.5" width="8.5" height="5.5" rx="1.7" />
          <rect x="13" y="10" width="8.5" height="11.5" rx="2" />
          <rect x="2.5" y="13" width="8.5" height="8.5" rx="2" />
        </>}
        {name === "accounts" && <>
          <path d="M4.2 5.2h14.2A2.6 2.6 0 0 1 21 7.8v10.1a2.6 2.6 0 0 1-2.6 2.6H5.6A3.1 3.1 0 0 1 2.5 17.4V7.1a1.9 1.9 0 0 1 1.7-1.9Z" />
          <path d="M4.5 3.5h12.8v2.2H4.5z" />
          <path d="M15.2 10.5H22v6h-6.8a3 3 0 0 1 0-6Z" />
          <circle cx="16.7" cy="13.5" r="1" fill="var(--mg-bg-surface)" />
        </>}
        {name === "receipts" && <>
          <path d="M10.8 2.5h2.4v10.1l3.4-3.4 1.7 1.7-6.3 6.3-6.3-6.3 1.7-1.7 3.4 3.4V2.5Z" />
          <path d="M4 15.5h3v3h10v-3h3v4.2c0 1-.8 1.8-1.8 1.8H5.8c-1 0-1.8-.8-1.8-1.8v-4.2Z" />
        </>}
        {name === "disbursements" && <>
          <path d="M10.8 21.5h2.4V11.4l3.4 3.4 1.7-1.7-6.3-6.3-6.3 6.3 1.7 1.7 3.4-3.4v10.1Z" />
          <path d="M4 4.3c0-1 .8-1.8 1.8-1.8h12.4c1 0 1.8.8 1.8 1.8v4.2h-3v-3H7v3H4V4.3Z" />
        </>}
        {name === "transfers" && <>
          <path d="M3 7.2h13.1l-2.7-2.7 1.6-1.6 5.5 5.5-5.5 5.5-1.6-1.6 2.7-2.7H3V7.2Z" />
          <path d="M21 16.8H7.9l2.7 2.7L9 21.1l-5.5-5.5L9 10.1l1.6 1.6-2.7 2.7H21v2.4Z" />
        </>}
        {name === "reconciliation" && <>
          <path d="M5 2.5h9.5L20 8v12.2c0 1-.8 1.8-1.8 1.8H5c-1 0-1.8-.8-1.8-1.8V4.3c0-1 .8-1.8 1.8-1.8Z" />
          <path d="M14 2.8V8h5.2" fill="var(--mg-bg-surface)" />
          <path d="m7.1 14.2 1.6-1.6 2 2 4.5-4.5 1.6 1.6-6.1 6.1-3.6-3.6Z" fill="var(--mg-bg-surface)" />
        </>}
        {name === "forecasts" && <>
          <path d="M3 20.5h18v1.8H1.8V3H3v17.5Z" />
          <rect x="5.2" y="12.5" width="3.2" height="6.2" rx="1" />
          <rect x="10.4" y="9.2" width="3.2" height="9.5" rx="1" />
          <rect x="15.6" y="5.5" width="3.2" height="13.2" rx="1" />
          <path d="m5.2 9.4 4.5-3.1 4 1.4 4.9-4.1 1.4 1.7-5.8 4.8-4.1-1.4-3.7 2.6-1.2-1.9Z" />
        </>}
        {name === "cashJournal" && <>
          <path d="M5 2.5h14c1 0 1.8.8 1.8 1.8v15.4c0 1-.8 1.8-1.8 1.8H5c-1 0-1.8-.8-1.8-1.8V4.3c0-1 .8-1.8 1.8-1.8Z" />
          <rect x="7" y="6" width="2.2" height="2.2" rx=".5" fill="var(--mg-bg-surface)" />
          <rect x="11" y="6.4" width="6.2" height="1.3" rx=".6" fill="var(--mg-bg-surface)" />
          <rect x="7" y="11" width="2.2" height="2.2" rx=".5" fill="var(--mg-bg-surface)" />
          <rect x="11" y="11.4" width="6.2" height="1.3" rx=".6" fill="var(--mg-bg-surface)" />
          <rect x="7" y="16" width="2.2" height="2.2" rx=".5" fill="var(--mg-bg-surface)" />
          <rect x="11" y="16.4" width="6.2" height="1.3" rx=".6" fill="var(--mg-bg-surface)" />
        </>}
        {name === "reports" && <>
          <path d="M5 2.5h9.5L20 8v12.2c0 1-.8 1.8-1.8 1.8H5c-1 0-1.8-.8-1.8-1.8V4.3c0-1 .8-1.8 1.8-1.8Z" />
          <path d="M14 2.8V8h5.2" fill="var(--mg-bg-surface)" />
          <rect x="7" y="14.5" width="2.4" height="4" rx=".6" fill="var(--mg-bg-surface)" />
          <rect x="10.8" y="11.5" width="2.4" height="7" rx=".6" fill="var(--mg-bg-surface)" />
          <rect x="14.6" y="9.5" width="2.4" height="9" rx=".6" fill="var(--mg-bg-surface)" />
        </>}
      </g>
    </svg>
  );
}

export function TreasuryNavigation({
  dashboard,
  accounts,
  receipts,
  disbursements,
  transfers,
  reconciliation,
  forecasts,
  cashJournal,
  reports,
  activities,
}: {
  dashboard: ReactNode;
  activities: ReactNode;
  accounts: ReactNode;
  receipts: ReactNode;
  disbursements: ReactNode;
  transfers: ReactNode;
  reconciliation: ReactNode;
  forecasts: ReactNode;
  cashJournal: ReactNode;
  reports: ReactNode;
}) {
  const [active, setActive] = useState<Section>("dashboard");
  const panels: Record<Section, ReactNode> = {
    dashboard,
    accounts,
    receipts,
    disbursements,
    transfers,
    reconciliation,
    forecasts,
    cashJournal,
    reports,
  };

  const activeItem = items.find((item) => item.id === active) ?? items[0];

  return (
    <div className={styles.workspace}>
      {active === "dashboard" ? (
        <>
          <div className={styles.overviewGrid}>
            <section className={styles.overviewPanel} aria-labelledby="treasury-dashboard-title">
              <h2 className={styles.sectionTitle} id="treasury-dashboard-title">Tableau de bord</h2>
              {dashboard}
            </section>
            <section className={styles.overviewPanel} aria-labelledby="treasury-activities-title">
              <h2 className={styles.sectionTitle} id="treasury-activities-title">Activités récentes</h2>
              {activities}
            </section>
          </div>
          <div className={styles.sectionContext} aria-live="polite">
            <h2 className={styles.sectionTitle}>{activeItem.title}</h2>
            <p className={styles.sectionDescription}>{activeItem.description}</p>
          </div>
          <nav className={`${styles.desktopNav} ${styles.sectionsGridContainer}`} aria-label="Navigation Trésorerie">
            {items.map((item) => (
              <button key={item.id} type="button"
                className={active === item.id ? `${styles.sectionNavItem} ${styles.navActive}` : styles.sectionNavItem}
                aria-pressed={active === item.id}
                onClick={() => setActive(item.id)}>
                <TreasuryIcon name={item.id} />
                <span className={styles.navTextGroup}>
                  <strong className={styles.navTitle}>{item.title}</strong>
                  <span className={styles.navSubtitle}>{item.description}</span>
                </span>
              </button>
            ))}
          </nav>
        </>
      ) : (
        <>
          <div className={styles.sectionContext} aria-live="polite">
            <button
              type="button"
              className={styles.backButton}
              aria-label="Retour au tableau de bord"
              title="Retour au tableau de bord"
              onClick={() => setActive("dashboard")}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <path d="m15 18-6-6 6-6" fill="none" stroke="var(--mg-accent-soft-fg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div className={styles.sectionHeading}>
              <h2 className={styles.sectionTitle}>{activeItem.title}</h2>
              <p className={styles.sectionDescription}>{activeItem.description}</p>
            </div>
          </div>
          <nav className={`${styles.desktopNav} ${styles.sectionsGridContainer}`} aria-label="Navigation Trésorerie">
            {items.map((item) => (
              <button key={item.id} type="button"
                className={active === item.id ? `${styles.sectionNavItem} ${styles.navActive}` : styles.sectionNavItem}
                aria-pressed={active === item.id}
                onClick={() => setActive(item.id)}>
                <TreasuryIcon name={item.id} />
                <span className={styles.navTextGroup}>
                  <strong className={styles.navTitle}>{item.title}</strong>
                  <span className={styles.navSubtitle}>{item.description}</span>
                </span>
              </button>
            ))}
          </nav>
          <section className={styles.sectionView} aria-label={activeItem.title}>
            <div className={styles.panel}>{panels[active]}</div>
          </section>
        </>
      )}
    </div>
  );
}
