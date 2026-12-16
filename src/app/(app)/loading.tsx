"use client";

import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";

const MODULE_LABELS: Record<string, string> = {
  tresorerie: "Trésorerie",
  factures: "Factures",
  devis: "Devis",
  paiements: "Paiements",
  depenses: "Dépenses",
  clients: "Clients",
  fournisseurs: "Fournisseurs",
  comptabilite: "Comptabilité",
  articles: "Articles & stocks",
  projets: "Projets",
  rapports: "Rapports",
  dashboard: "Tableau de bord",
};

function moduleTitle(pathname: string) {
  const segment = pathname.split("/").filter(Boolean)[0] ?? "dashboard";
  return MODULE_LABELS[segment] ?? segment.replaceAll("-", " ").replace(/^./, value => value.toLocaleUpperCase());
}

function Skeleton({ className, style }: { className: string; style?: CSSProperties }) {
  return <div aria-hidden="true" className={"mg-skeleton " + className} style={style} />;
}

/**
 * Route-level loading UI shared by every authenticated module.
 * The persistent app shell stays mounted while the destination's server
 * components and data are being prepared.
 */
export default function AppModuleLoading() {
  const pathname = usePathname();
  const title = moduleTitle(pathname);

  return (
    <section className="module-loading" aria-busy="true" aria-labelledby="module-loading-title">
      <p role="status" className="module-loading-status">Chargement du module {title}…</p>
      <header className="pageHead">
        <div>
          <p className="eyebrow">Espace de travail</p>
          <h1 id="module-loading-title">{title}</h1>
          <p>Préparation de votre espace et de ses informations…</p>
        </div>
      </header>

      <nav aria-label={"Structure du module " + title} className="module-loading-nav" aria-hidden="true">
        {["Vue générale", "Activités", "Historique"].map((label, index) => (
          <Skeleton key={label} className="module-loading-nav-item" style={{ width: index === 0 ? 132 : 104, height: 38 }} />
        ))}
      </nav>

      <div className="module-loading-metrics" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <section className="card module-loading-card" key={index}>
            <Skeleton className="module-loading-line" style={{ width: "46%", height: 11 }} />
            <Skeleton className="module-loading-value" style={{ width: index === 1 ? "68%" : "54%", height: 27 }} />
            <Skeleton className="module-loading-line" style={{ width: "34%", height: 9 }} />
          </section>
        ))}
      </div>

      <section className="section module-loading-panel" aria-label="Contenu du module en cours de préparation">
        <div className="module-loading-panel-heading">
          <Skeleton className="module-loading-line" style={{ width: 190, height: 19 }} />
          <Skeleton className="module-loading-line" style={{ width: 112, height: 34 }} />
        </div>
        <div className="module-loading-table" aria-hidden="true">
          {Array.from({ length: 5 }, (_, row) => (
            <div className="module-loading-table-row" key={row}>
              <Skeleton className="module-loading-line" style={{ width: "22%", height: 12 }} />
              <Skeleton className="module-loading-line" style={{ width: "34%", height: 12 }} />
              <Skeleton className="module-loading-line" style={{ width: "16%", height: 12 }} />
              <Skeleton className="module-loading-line" style={{ width: "12%", height: 12 }} />
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
