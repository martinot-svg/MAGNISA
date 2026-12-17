import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const modulePaths = [
  "src/app/(app)/administration-identites/page.tsx",
  "src/app/(app)/administration-magnibox/page.tsx",
  "src/app/(app)/analyse/page.tsx",
  "src/app/(app)/approvisionnements/page.tsx",
  "src/app/(app)/articles/page.tsx",
  "src/app/(app)/audit/page.tsx",
  "src/app/(app)/bibliotheque-documents/page.tsx",
  "src/app/(app)/budget/page.tsx",
  "src/app/(app)/clients/page.tsx",
  "src/app/(app)/commandes/page.tsx",
  "src/app/(app)/commissions/page.tsx",
  "src/app/(app)/comptabilite/page.tsx",
  "src/app/(app)/comptes-associes/page.tsx",
  "src/app/(app)/dashboard/page.tsx",
  "src/app/(app)/depenses/page.tsx",
  "src/app/(app)/dettes/page.tsx",
  "src/app/(app)/emprunts/page.tsx",
  "src/app/(app)/etats-financiers/page.tsx",
  "src/app/(app)/exercices-comptables/page.tsx",
  "src/app/(app)/fournisseurs/page.tsx",
  "src/app/(app)/identite-documents/page.tsx",
  "src/app/(app)/identite-documents/page.tsx",
  "src/app/(app)/immobilisations/page.tsx",
  "src/app/(app)/inventaires/page.tsx",
  "src/app/(app)/mandats-clients/page.tsx",
  "src/app/(app)/modeles-documents/page.tsx",
  "src/app/(app)/mon-profil/page.tsx",
  "src/app/(app)/mouvements-stock/page.tsx",
  "src/app/(app)/notifications/page.tsx",
  "src/app/(app)/orbit/page.tsx",
  "src/app/(app)/paie/page.tsx",
  "src/app/(app)/paiements/page.tsx",
  "src/app/(app)/parametres/page.tsx",
  "src/app/(app)/prestations-recurrentes/page.tsx",
  "src/app/(app)/projets/page.tsx",
  "src/app/(app)/prospects/page.tsx",
  "src/app/(app)/rapports/page.tsx",
  "src/app/(app)/reservations/page.tsx",
  "src/app/(app)/services/page.tsx",
  "src/app/(app)/utilisateurs/page.tsx"
  "src/app/(app)/clients/[id]/contributions/page.tsx",
  "src/app/(app)/clients/[id]/page.tsx",
  "src/app/(app)/devis/[id]/page.tsx",
  "src/app/(app)/devis/nouveau/page.tsx",
  "src/app/(app)/emprunts/[id]/avenant/page.tsx",
  "src/app/(app)/emprunts/[id]/cloture/page.tsx",
  "src/app/(app)/emprunts/[id]/page.tsx",
  "src/app/(app)/emprunts/[id]/remboursements/[repaymentId]/contrepassation/page.tsx",
  "src/app/(app)/factures/[id]/page.tsx",
  "src/app/(app)/factures/nouvelle/page.tsx",
  "src/app/(app)/fiscalite-social/calendrier/page.tsx",
  "src/app/(app)/fiscalite/calendrier/page.tsx",
  "src/app/(app)/modeles-documents/historique/page.tsx",
  "src/app/(app)/notifications/parametres/contrats/page.tsx",
  "src/app/(app)/notifications/parametres/page.tsx",
  "src/app/(app)/orbit/action/page.tsx",
  "src/app/(app)/orbit/action/taches/page.tsx",
  "src/app/(app)/orbit/magnibox/administration/page.tsx",
  "src/app/(app)/orbit/magnibox/agenda/page.tsx",
  "src/app/(app)/orbit/magnibox/configuration/page.tsx",
  "src/app/(app)/orbit/magnibox/domaines-gratuits/page.tsx",
  "src/app/(app)/orbit/magnibox/domaines/[domainId]/page.tsx",
  "src/app/(app)/orbit/magnibox/domaines/page.tsx",
  "src/app/(app)/orbit/magnibox/extensions/page.tsx",
  "src/app/(app)/orbit/magnibox/interne/page.tsx",
  "src/app/(app)/orbit/magnibox/messagerie/page.tsx",
  "src/app/(app)/orbit/magnibox/page.tsx",
  "src/app/(app)/orbit/planner/page.tsx",
  "src/app/(app)/orbit/time/page.tsx",
  "src/app/(app)/paie/bulletins/[id]/page.tsx",
  "src/app/(app)/paie/parametres/page.tsx",
  "src/app/(app)/paie/veille-reglementaire/page.tsx",
  "src/app/(app)/prospects/[id]/page.tsx",
  "src/app/(app)/prospects/settings/page.tsx",
  "src/app/(app)/tresorerie/comptes/[id]/page.tsx",
];

describe("application-wide progressive module shells", () => {
  it.each(modulePaths)("%s renders a synchronous boundary before async workspace reads", (path) => {
    const source = readFileSync(path, "utf8");
    expect(source, path).toContain('import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary"');
    expect(source, path).toMatch(/export default function[\s\S]*?<ProgressiveModuleBoundary[\s\S]*?<\w+Workspace/);
    expect(source, path).toMatch(/async function \w+Workspace/);
  });

  it("keeps the fallback accessible and lightweight", () => {
    const source = readFileSync("src/components/progressive-module-boundary.tsx", "utf8");
    expect(source).toContain("<Suspense");
    expect(source).toContain('aria-busy="true"');
    expect(source).toContain('role="status"');
    expect(source).toContain("module-loading-table-row");
  });
});
