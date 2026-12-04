import Link from "next/link";
import type { ReactNode } from "react";

export function PersonalSpaceDetail({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <main className="auth authPremium" style={{ maxWidth: 1120, margin: "0 auto", paddingBottom: 40 }}>
    <p className="eyebrow">MAGNISA — Compte personnel</p><h1>{title}</h1>
    {description ? <p className="muted">{description}</p> : null}
    <p><Link className="button" href="/espace-personnel">← Retour au menu du compte personnel</Link></p>
    {children}
  </main>;
}
