# Inventaire des routes MAGNISA — audit Design System

- Dépôt : `martinot-svg/MAGNISA`
- Référence : `main` au commit `c7d3990488dca13a17dc04851fc3ad304ee90e34`
- Méthode : extraction de l'arbre GitHub récursif ; routes identifiées par les fichiers Next.js `page.tsx`.
- Total : **93 routes**.
- Attention : les groupes de routes Next.js entre parenthèses, comme `(app)`, ne font pas partie de l'URL publique. Les segments entre crochets sont des paramètres dynamiques.

## Application authentifiée (81)

- `src/app/(app)/administration-identites/page.tsx`
- `src/app/(app)/administration-magnibox/page.tsx`
- `src/app/(app)/analyse/page.tsx`
- `src/app/(app)/approvisionnements/page.tsx`
- `src/app/(app)/articles/page.tsx`
- `src/app/(app)/audit/page.tsx`
- `src/app/(app)/bibliotheque-documents/page.tsx`
- `src/app/(app)/budget/page.tsx`
- `src/app/(app)/clients/[id]/contributions/page.tsx`
- `src/app/(app)/clients/[id]/page.tsx`
- `src/app/(app)/clients/page.tsx`
- `src/app/(app)/commandes/page.tsx`
- `src/app/(app)/commissions/page.tsx`
- `src/app/(app)/comptabilite/page.tsx`
- `src/app/(app)/comptes-associes/page.tsx`
- `src/app/(app)/dashboard/page.tsx`
- `src/app/(app)/depenses/page.tsx`
- `src/app/(app)/dettes/page.tsx`
- `src/app/(app)/devis/[id]/page.tsx`
- `src/app/(app)/devis/nouveau/page.tsx`
- `src/app/(app)/devis/page.tsx`
- `src/app/(app)/emprunts/[id]/avenant/page.tsx`
- `src/app/(app)/emprunts/[id]/cloture/page.tsx`
- `src/app/(app)/emprunts/[id]/page.tsx`
- `src/app/(app)/emprunts/[id]/remboursements/[repaymentId]/contrepassation/page.tsx`
- `src/app/(app)/emprunts/page.tsx`
- `src/app/(app)/etats-financiers/page.tsx`
- `src/app/(app)/exercices-comptables/page.tsx`
- `src/app/(app)/factures/[id]/page.tsx`
- `src/app/(app)/factures/nouvelle/page.tsx`
- `src/app/(app)/factures/page.tsx`
- `src/app/(app)/fiscalite-social/calendrier/page.tsx`
- `src/app/(app)/fiscalite-social/page.tsx`
- `src/app/(app)/fiscalite/calendrier/page.tsx`
- `src/app/(app)/fournisseurs/page.tsx`
- `src/app/(app)/identite-documents/page.tsx`
- `src/app/(app)/immobilisations/page.tsx`
- `src/app/(app)/inventaires/page.tsx`
- `src/app/(app)/mandats-clients/page.tsx`
- `src/app/(app)/modeles-documents/historique/page.tsx`
- `src/app/(app)/modeles-documents/page.tsx`
- `src/app/(app)/mon-profil/page.tsx`
- `src/app/(app)/mouvements-stock/page.tsx`
- `src/app/(app)/notifications/page.tsx`
- `src/app/(app)/notifications/parametres/contrats/page.tsx`
- `src/app/(app)/notifications/parametres/page.tsx`
- `src/app/(app)/orbit/action/page.tsx`
- `src/app/(app)/orbit/action/taches/page.tsx`
- `src/app/(app)/orbit/inbox/page.tsx`
- `src/app/(app)/orbit/magnibox/administration/page.tsx`
- `src/app/(app)/orbit/magnibox/agenda/page.tsx`
- `src/app/(app)/orbit/magnibox/boites/page.tsx`
- `src/app/(app)/orbit/magnibox/configuration/page.tsx`
- `src/app/(app)/orbit/magnibox/courrier/page.tsx`
- `src/app/(app)/orbit/magnibox/domaines-gratuits/page.tsx`
- `src/app/(app)/orbit/magnibox/domaines/[domainId]/page.tsx`
- `src/app/(app)/orbit/magnibox/domaines/page.tsx`
- `src/app/(app)/orbit/magnibox/extensions/page.tsx`
- `src/app/(app)/orbit/magnibox/interne/page.tsx`
- `src/app/(app)/orbit/magnibox/messagerie/page.tsx`
- `src/app/(app)/orbit/magnibox/page.tsx`
- `src/app/(app)/orbit/page.tsx`
- `src/app/(app)/orbit/planner/page.tsx`
- `src/app/(app)/orbit/time/page.tsx`
- `src/app/(app)/paie/bulletins/[id]/page.tsx`
- `src/app/(app)/paie/page.tsx`
- `src/app/(app)/paie/parametres/page.tsx`
- `src/app/(app)/paie/veille-reglementaire/page.tsx`
- `src/app/(app)/paiements/page.tsx`
- `src/app/(app)/parametres/page.tsx`
- `src/app/(app)/prestations-recurrentes/page.tsx`
- `src/app/(app)/projets/page.tsx`
- `src/app/(app)/prospects/[id]/page.tsx`
- `src/app/(app)/prospects/page.tsx`
- `src/app/(app)/prospects/settings/page.tsx`
- `src/app/(app)/rapports/page.tsx`
- `src/app/(app)/reservations/page.tsx`
- `src/app/(app)/services/page.tsx`
- `src/app/(app)/tresorerie/comptes/[id]/page.tsx`
- `src/app/(app)/tresorerie/page.tsx`
- `src/app/(app)/utilisateurs/page.tsx`

## budget-personnel (1)

- `src/app/budget-personnel/page.tsx`

## choisir-organisation (1)

- `src/app/choisir-organisation/page.tsx`

## creer-entreprise (1)

- `src/app/creer-entreprise/page.tsx`

## espace-personnel (1)

- `src/app/espace-personnel/page.tsx`

## forgot-password (1)

- `src/app/forgot-password/page.tsx`

## login (1)

- `src/app/login/page.tsx`

## onboarding (1)

- `src/app/onboarding/page.tsx`

## Accueil public (1)

- `src/app/page.tsx`

## reset-password (1)

- `src/app/reset-password/page.tsx`

## signup (1)

- `src/app/signup/page.tsx`

## verify-email (1)

- `src/app/verify-email/page.tsx`

## verify-majority (1)

- `src/app/verify-majority/page.tsx`

## Limites de l'inventaire

Cet inventaire couvre les pages Next.js repérées par `page.tsx`. Il ne compte pas les layouts, composants, API routes, route handlers, pages générées dynamiquement sans fichier `page.tsx`, ni les interfaces rendues à l'intérieur d'une même page selon l'état utilisateur. Ces éléments doivent être cartographiés séparément.
