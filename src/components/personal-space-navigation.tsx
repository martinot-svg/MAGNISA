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
  const surface = "var(--mg-bg-surface)";
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--mg-cyan-400)" />
          <stop offset="35%" stopColor="var(--mg-blue-500)" />
          <stop offset="55%" stopColor="var(--mg-indigo-500)" />
          <stop offset="78%" stopColor="var(--mg-violet-500)" />
          <stop offset="100%" stopColor="var(--mg-magenta-500)" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradientId})`} stroke={surface} strokeWidth="1.05" strokeLinejoin="round" strokeLinecap="round">
        {name === "identity" && <>
          <circle cx="12" cy="7.2" r="4.1" />
          <path d="M3.3 20.8c.35-4.45 3.8-6.9 8.7-6.9s8.35 2.45 8.7 6.9c.03.42-.3.75-.72.75H4.02c-.42 0-.75-.33-.72-.75Z" />
        </>}
        {name === "companies" && <>
          <path d="M4 21V5.4C4 4.63 4.63 4 5.4 4h8.2c.77 0 1.4.63 1.4 1.4V8h3.6c.77 0 1.4.63 1.4 1.4V21H4Z" />
          <path d="M9 21v-3.5c0-.83.67-1.5 1.5-1.5h1c.83 0 1.5.67 1.5 1.5V21Z" fill={surface} stroke="none" />
          <path d="M7 8h2v2H7zm0 4h2v2H7zm4-4h2v2h-2zm0 4h2v2h-2zm5 0h2v2h-2zm0 4h2v2h-2z" fill={surface} stroke="none" />
        </>}
        {name === "access" && <>
          <path d="m12 2.2 8 2.8v5.7c0 5.1-3.2 8.8-8 11.1-4.8-2.3-8-6-8-11.1V5l8-2.8Z" />
          <path d="m10.7 13.9-2-2 1.42-1.42 1.3 1.3 2.55-2.55 1.42 1.42-3.97 3.97a.5.5 0 0 1-.72 0Z" fill={surface} stroke="none" />
        </>}
        {name === "invitations" && <>
          <path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13Z" />
          <path d="m5 6.2 7 5.25 7-5.25M5 8.75v9.75c0 .44.36.8.8.8h12.4c.44 0 .8-.36.8-.8V8.75l-6.4 4.8a1 1 0 0 1-1.2 0L5 8.75Z" fill="none" stroke={surface} strokeWidth="1.35" />
        </>}
        {name === "history" && <>
          <path d="M12 3a9 9 0 1 1-8.4 5.78l1.86.74A7 7 0 1 0 12 5V2l4 3.5L12 9V6.98A7 7 0 0 0 12 7a5 5 0 1 0 5 5h2a7 7 0 1 1-7-7Z" />
          <path d="M11 8h2v4.1l2.7 1.62-1.03 1.72L11 13V8Z" fill={surface} stroke="none" />
        </>}
      </g>
      {name === "wallet" && <image href="/images/personal-space/budget-personnel.svg" x="0" y="0" width="24" height="24" preserveAspectRatio="xMidYMid meet" />}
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
