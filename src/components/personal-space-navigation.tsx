"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./personal-space-navigation.module.css";

type IconName = "identity" | "companies" | "access" | "invitations" | "history" | "wallet";

const cards: Array<{ id: string; title: string; description: string; href: string; icon: IconName }> = [
  { id: "identity", title: "Mon identité", description: "Profil, coordonnées et informations du compte.", href: "/espace-personnel/identite", icon: "identity" },
  { id: "companies", title: "Mes entreprises", description: "Entreprises associées et espaces professionnels.", href: "/espace-personnel/entreprises", icon: "companies" },
  { id: "access", title: "Organisations et accès", description: "Rôles, adhésions et sélection sécurisée.", href: "/choisir-organisation", icon: "access" },
  { id: "invitations", title: "Mes invitations", description: "Invitations reçues et réponses en attente.", href: "/espace-personnel/invitations", icon: "invitations" },
  { id: "history", title: "Historique des invitations", description: "Invitations précédentes, dates et statuts.", href: "/espace-personnel/historique-invitations", icon: "history" },
  { id: "wallet", title: "Budget personnel", description: "Soldes, revenus, dépenses et épargne.", href: "/budget-personnel", icon: "wallet" },
];

function CardIcon({ name }: { name: IconName }) {
  const gradientId = `personal-space-gradient-${name}`;
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--mg-logo-cyan)" />
          <stop offset="35%" stopColor="var(--mg-logo-blue)" />
          <stop offset="58%" stopColor="var(--mg-logo-indigo)" />
          <stop offset="80%" stopColor="var(--mg-logo-violet)" />
          <stop offset="100%" stopColor="var(--mg-logo-magenta)" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradientId})`}>
        {name === "identity" && <>
          <path d="M12 2.5a4.35 4.35 0 1 0 0 8.7 4.35 4.35 0 0 0 0-8.7ZM4.1 20.9c.35-4.3 3.3-7.1 7.9-7.1s7.55 2.8 7.9 7.1c.05.65-.42 1.1-1.05 1.1H5.15c-.63 0-1.1-.45-1.05-1.1Z" />
        </>}
        {name === "companies" && <>
          <path d="M4 21.5V4.4c0-.77.63-1.4 1.4-1.4h8.2c.77 0 1.4.63 1.4 1.4V8h3.6c.77 0 1.4.63 1.4 1.4v12.1H4Zm5.1 0v-3.7c0-.83.67-1.5 1.5-1.5h.8c.83 0 1.5.67 1.5 1.5v3.7H9.1Z" />
          <path d="M7 6.2h2.2v2.2H7zm4 0h2.2v2.2H11zm-4 4h2.2v2.2H7zm4 0h2.2v2.2H11zm5 0h2.2v2.2H16zm0 4h2.2v2.2H16z" fill="var(--mg-bg-surface)" />
        </>}
        {name === "access" && <>
          <path d="M12 2.1 21 5v5.45c0 5.35-3.55 9.35-9 11.45-5.45-2.1-9-6.1-9-11.45V5l9-2.9Zm0 2.2L5.2 6.45v4c0 4.25 2.65 7.55 6.8 9.35 4.15-1.8 6.8-5.1 6.8-9.35v-4L12 4.3Z" />
          <path d="m10.45 14.9-2.6-2.6 1.55-1.55 1.05 1.05 4.15-4.15 1.55 1.55-5.7 5.7Z" fill="var(--mg-bg-surface)" />
        </>}
        {name === "invitations" && <>
          <path d="M4.2 3.2h15.6c1.22 0 2.2.98 2.2 2.2v13.2c0 1.22-.98 2.2-2.2 2.2H4.2C2.98 20.8 2 19.82 2 18.6V5.4c0-1.22.98-2.2 2.2-2.2Zm0 2.2v.4l7.8 5.65 7.8-5.65v-.4H4.2Zm15.6 13.2V8.5l-7.15 5.18a1.1 1.1 0 0 1-1.3 0L4.2 8.5v10.1h15.6Z" />
        </>}
        {name === "history" && <>
          <path d="M12 2.2a9.8 9.8 0 1 1-9.35 6.85H5a7.1 7.1 0 1 0 1.45-2.4L9 9.2H2V2.3l2.55 2.55A9.75 9.75 0 0 1 12 2.2Z" />
          <path d="M10.8 6.6h2.4v5l3.1 1.85-1.25 2.05-4.25-2.55V6.6Z" fill="var(--mg-bg-surface)" />
        </>}
        {name === "wallet" && <>
          <path d="M4.2 4.1h14.1c1.1 0 2 .9 2 2v1.2H6.1A3.1 3.1 0 0 0 3 10.4v8.1c0 1.1.9 2 2 2h14.1c1.1 0 2-.9 2-2v-1.2h.9v-2.2h-.9v-4.2h.9V8.7h-.9V6.1c0-2.1-1.7-3.8-3.8-3.8H4.2A2.2 2.2 0 0 0 2 4.5v1.8h2.2V4.1Z" />
          <path d="M6.1 9.5h14.2v7.6H6.1a1.1 1.1 0 0 1-1.1-1.1v-5.4a1.1 1.1 0 0 1 1.1-1.1Z" />
          <path d="M16.2 11.4a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8Z" fill="var(--mg-bg-surface)" />
        </>}
      </g>
    </svg>
  );
}

export function PersonalSpaceNavigation() {
  const pathname = usePathname();
  return <nav id="menu-compte-personnel" className={styles.grid} aria-label="Navigation du compte personnel">
    {cards.map(card => {
      const active = pathname === card.href;
      return <Link key={card.id} href={card.href} className={`${styles.card} ${active ? styles.active : ""}`}
        aria-label={`${card.title}. ${card.description}`} aria-current={active ? "page" : undefined}>
        <span className={styles.iconWrap}><CardIcon name={card.icon} /></span>
        <span className={styles.copy}><span className={styles.title}>{card.title}</span><span className={styles.description}>{card.description}</span></span>
        <span className={styles.chevron} aria-hidden="true">↗</span>
      </Link>;
    })}
  </nav>;
}
