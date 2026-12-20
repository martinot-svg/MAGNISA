import Link from "next/link";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission } from "@/lib/permissions";

const groups = [
  {
    title: "Entreprise et préférences communes",
    description: "Les informations et règles communes à l’organisation, utilisées par les modules concernés.",
    items: [
      { title: "Paramètres généraux", description: "Identité, coordonnées, devise de l’organisation, numérotation, fonctionnalités et configuration commerciale disponible.", href: "/parametres" },
    ],
  },
  {
    title: "Commerce et documents",
    description: "Les réglages qui pilotent les documents commerciaux et leur présentation.",
    items: [
      { title: "Identité documentaire", description: "Identité visuelle et informations utilisées dans les documents.", href: "/identite-documents" },
      { title: "Modèles de documents", description: "Modèles, présentation et options propres aux types de documents.", href: "/modeles-documents" },
      { title: "Bibliothèque documentaire", description: "Modèles et ressources documentaires disponibles pour l’organisation.", href: "/bibliotheque-documents" },
    ],
  },
  {
    title: "Ressources humaines et paie",
    description: "Les référentiels réglementaires et paramètres propres au traitement de la paie.",
    items: [
      { title: "Paramètres de paie", description: "Référentiels réglementaires versionnés, périodes d’application et validation.", href: "/paie/parametres" },
      { title: "Veille réglementaire", description: "Sources de veille et suivi des mises à jour réglementaires.", href: "/paie/veille-reglementaire" },
    ],
  },
  {
    title: "Notifications et automatisations",
    description: "Les règles de rappel et de suivi propres aux processus concernés.",
    items: [
      { title: "Rappels de factures", description: "Activation et calendrier des rappels internes d’échéance.", href: "/notifications/parametres" },
      { title: "Rappels de contrats", description: "Anticipation des renouvellements et fins de contrats.", href: "/notifications/parametres/contrats" },
    ],
  },
];

export default async function SettingsHubPage() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "settings.manage");

  return (
    <>
      <div className="pageHead">
        <div>
          <p className="eyebrow">Administration · Référentiel commun</p>
          <h1>Centre de configuration</h1>
          <p>Retrouve les paramètres de l’organisation dans un espace unique. Les réglages communs sont définis une fois et réutilisés par les modules concernés ; les règles métier spécialisées restent propres à leur domaine.</p>
        </div>
        <Link className="button secondary" href="/parametres">Paramètres généraux</Link>
      </div>
      <div className="section">
        <div className="card">
          <h2>Une configuration cohérente pour toute l’organisation</h2>
          <p className="muted">Les paramètres partagés ne doivent pas être ressaisis dans chaque module. Les paramètres spécifiques — par exemple les règles réglementaires de paie ou les rappels de contrats — restent versionnés et gérés dans leur domaine. Chaque réglage conserve les contrôles d’accès et l’isolation de l’organisation.</p>
        </div>
      </div>
      {groups.map((group) => (
        <section className="section" key={group.title}>
          <div className="pageHead">
            <div>
              <h2>{group.title}</h2>
              <p className="muted">{group.description}</p>
            </div>
          </div>
          <div className="grid2">
            {group.items.map((item) => (
              <Link className="card" href={item.href} key={item.href} style={{ display: "block", textDecoration: "none" }}>
                <h3>{item.title}</h3>
                <p className="muted">{item.description}</p>
                <span className="button secondary">Ouvrir les paramètres</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
