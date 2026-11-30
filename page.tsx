import Link from "next/link";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic";
export default async function Home() {
  let domainCount=0, mailboxCount=0, messageCount=0, dbReady=true;
  try { [domainCount,mailboxCount,messageCount]=await Promise.all([db.domain.count(),db.mailbox.count(),db.message.count()]); } catch { dbReady=false; }
  return <main className="shell">
    <header className="top"><div className="brand">Magni<span>box</span></div><div className="pill">MESSAGERIE PROFESSIONNELLE</div></header>
    <div className="layout"><aside className="side"><Link className="nav active" href="/">Vue d’ensemble</Link><a className="nav" href="/api/domains">Domaines · API</a><a className="nav" href="/api/mailboxes">Boîtes · API</a><a className="nav" href="/api/health">État du service</a></aside>
    <section className="panel"><h1 className="heading">Votre espace de messagerie</h1><p className="sub">Gérez les domaines, les adresses professionnelles et les échanges de votre organisation.</p>
      <div className="stats"><div className="stat"><small>Domaines enregistrés</small><strong>{domainCount}</strong></div><div className="stat"><small>Boîtes mail</small><strong>{mailboxCount}</strong></div><div className="stat"><small>Messages indexés</small><strong>{messageCount}</strong></div></div>
      <div className="notice"><b>{dbReady ? "Base de données connectée." : "Base de données non configurée."}</b><br/>Cette version fournit les fondations applicatives et les API. Pour envoyer et recevoir des courriels en production, configurez le serveur SMTP/IMAP, le provisionnement des comptes et les enregistrements DNS décrits dans le guide de déploiement.</div>
      <h2 style={{fontSize:17,marginTop:28}}>Démarrage rapide</h2><ol style={{color:"#626777",fontSize:14,lineHeight:1.9}}><li>Configurez les variables de <code>.env</code>.</li><li>Lancez PostgreSQL et appliquez les migrations Prisma.</li><li>Branchez l’authentification Magnisa côté serveur.</li><li>Configurez votre fournisseur mail et vérifiez SPF, DKIM et DMARC.</li></ol>
    </section></div>
  </main>;
}