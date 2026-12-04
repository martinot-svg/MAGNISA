"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./personal-space-navigation.module.css";

type IconName = "identity" | "companies" | "access" | "invitations" | "history" | "wallet" | "settings";

const cards: Array<{ id: string; title: string; description: string; href: string; icon: IconName }> = [
  { id: "identity", title: "Mon identité", description: "Profil, coordonnées et informations du compte.", href: "#identite", icon: "identity" },
  { id: "companies", title: "Mes entreprises", description: "Entreprises associées et espaces professionnels.", href: "#mes-entreprises", icon: "companies" },
  { id: "access", title: "Organisations et accès", description: "Rôles, adhésions et sélection sécurisée.", href: "/choisir-organisation", icon: "access" },
  { id: "invitations", title: "Mes invitations", description: "Invitations reçues et réponses en attente.", href: "#invitations", icon: "invitations" },
  { id: "history", title: "Historique des invitations", description: "Invitations précédentes, dates et statuts.", href: "#historique-invitations", icon: "history" },
  { id: "wallet", title: "Budget personnel", description: "Soldes, revenus, dépenses et épargne.", href: "/budget-personnel", icon: "wallet" },
  { id: "settings", title: "Paramètres", description: "Informations du compte et résidence.", href: "#parametres-personnels", icon: "settings" },
];

function CardIcon({ name, active }: { name: IconName; active: boolean }) {
  const gradientId = `personal-space-gradient-${name}`;
  const fill = active ? `url(#${gradientId})` : "currentColor";
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" width="24" height="24" fill={fill} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--mg-cyan-400)" />
          <stop offset="35%" stopColor="var(--mg-blue-500)" />
          <stop offset="55%" stopColor="var(--mg-indigo-500)" />
          <stop offset="78%" stopColor="var(--mg-violet-500)" />
          <stop offset="100%" stopColor="var(--mg-magenta-500)" />
        </linearGradient>
      </defs>
      {name === "identity" && <><circle cx="12" cy="7.2" r="4.1" /><path d="M3.3 21c.35-4.55 3.8-7.1 8.7-7.1s8.35 2.55 8.7 7.1c.03.42-.3.75-.72.75H4.02c-.42 0-.75-.33-.72-.75Z" /></>}
      {name === "companies" && <><path d="M4 21V5.4c0-.77.63-1.4 1.4-1.4h8.2c.77 0 1.4.63 1.4 1.4V8h3.6c.77 0 1.4.63 1.4 1.4V21H4Zm3-13h2v2H7V8Zm0 4h2v2H7v-2Zm4-4h2v2h-2V8Zm0 4h2v2h-2v-2Zm5 0h2v2h-2v-2Zm0 4h2v2h-2v-2ZM9 21v-3.5c0-.83.67-1.5 1.5-1.5h1c.83 0 1.5.67 1.5 1.5V21H9Z" /></>}
      {name === "access" && <><path d="M12 2.2 20 5v5.7c0 5.1-3.2 8.8-8 11.1-4.8-2.3-8-6-8-11.1V5l8-2.8Zm0 3.05L7 7v3.7c0 3.65 2.08 6.42 5 8.1 2.92-1.68 5-4.45 5-8.1V7l-5-1.75Z" /><path d="m10.7 13.9-2-2 1.42-1.42 1.3 1.3 2.55-2.55 1.42 1.42-3.97 3.97a.5.5 0 0 1-.72 0Z" /></>}
      {name === "invitations" && <><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13Zm2 .3v.45l7 5.25 7-5.25V5.8c0-.44-.36-.8-.8-.8H5.8c-.44 0-.8.36-.8.8Zm14 2.95-6.4 4.8a1 1 0 0 1-1.2 0L5 8.75v9.75c0 .44.36.8.8.8h12.4c.44 0 .8-.36.8-.8V8.75Z" /></>}
      {name === "history" && <><path d="M12 3a9 9 0 1 1-8.4 5.78l1.86.74A7 7 0 1 0 12 5V2l4 3.5L12 9V6.98A7 7 0 0 0 12 7a5 5 0 1 0 5 5h2a7 7 0 1 1-7-7Z" /><path d="M11 8h2v4.1l2.7 1.62-1.03 1.72L11 13V8Z" /></>}
      {name === "wallet" && <image href="/images/personal-space/budget-personnel.svg" x="0" y="0" width="24" height="24" preserveAspectRatio="xMidYMid meet" /> }
      {name === "settings" && <><path d="m19.4 13.5 1.35 1.05-1.6 2.78-1.63-.66a7.8 7.8 0 0 1-1.42.82L15.85 19h-3.2l-.25-1.51a7.8 7.8 0 0 1-1.42-.82l-1.63.66-1.6-2.78 1.35-1.05a7.2 7.2 0 0 1 0-1.64L7.75 10.8l1.6-2.78 1.63.66a7.8 7.8 0 0 1 1.42-.82L12.65 6h3.2l.25 1.86a7.8 7.8 0 0 1 1.42.82l1.63-.66 1.6 2.78-1.35 1.06a7.2 7.2 0 0 1 0 1.64ZM14.25 15a2.32 2.32 0 1 0 0-4.64 2.32 2.32 0 0 0 0 4.64Z" /><path d="M5 4.5A1.5 1.5 0 1 1 2 4.5a1.5 1.5 0 0 1 3 0Z" /></>}
    </svg>
  );
}

export function PersonalSpaceNavigation() {
  const pathname = usePathname();
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const match = cards.find(card => card.href === pathname || (card.href.startsWith(pathname + "#")));
    if (match) setSelected(match.id);
    const syncHash = () => {
      const hash = window.location.hash;
      const anchor = cards.find(card => card.href.startsWith("#") && card.href === hash);
      if (anchor) setSelected(anchor.id);
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [pathname]);

  return (
    <nav id="menu-compte-personnel" className={styles.grid} aria-label="Navigation du compte personnel">
      {cards.map(card => {
        const active = selected === card.id;
        return (
          <Link
            key={card.id}
            href={card.href}
            className={`${styles.card} ${active ? styles.active : ""}`}
            aria-label={`${card.title}. ${card.description}`}
            aria-current={active ? "page" : undefined}
            onClick={() => setSelected(card.id)}
          >
            <span className={styles.iconWrap}><CardIcon name={card.icon} active={active} /></span>
            <span className={styles.copy}>
              <span className={styles.title}>{card.title}</span>
              <span className={styles.description}>{card.description}</span>
            </span>
            <span className={styles.chevron} aria-hidden="true">↗</span>
          </Link>
        );
      })}
    </nav>
  );
}
