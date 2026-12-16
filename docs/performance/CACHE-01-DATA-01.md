# CACHE-01 / DATA-01 — Première décision d'architecture

## Politique de cache

Les données MAGNISA sont multi-tenant et soumises à Supabase RLS. Les résultats d'authentification, profils, memberships, permissions, montants, clients et documents ne doivent pas être placés dans un cache partagé entre utilisateurs ou organisations.

La première optimisation est une mémoïsation strictement limitée à la requête serveur avec `React.cache` :
- `requireUser` : évite de répéter la résolution Auth/profil/contrôle d'âge au sein du même rendu serveur ;
- `requireOrganization` : évite de relire les adhésions et l'organisation active au sein du même rendu serveur ;
- aucun cache inter-requête, aucun cache navigateur pour les données confidentielles ;
- la RLS et les contrôles de permission restent exécutés par Supabase et les fonctions métier.

Les catalogues publics/versionnés peuvent être mis en cache séparément avec une durée explicite. Exemple existant : catalogue IANA avec revalidation quotidienne. Toute mise en cache métier ultérieure devra préciser la clé (user + organization + permission scope), la fraîcheur, les événements d'invalidation et le comportement de révocation.

## DATA-01 — Vérifications Supabase en lecture seule

Périmètre dashboard : invoices, payments, expenses, financial_accounts, supplier_invoices, tax_obligations, social_obligations, loans, partner_account_movements.

- RLS activée sur les neuf tables ; politiques présentes (1 à 3 selon table).
- Aucune clé étrangère sans index couvrant détectée sur ces neuf tables.
- Index existants couvrent notamment invoices (organization_id/status/due_date) et payments (organization_id/paid_at).
- Les autres index de filtrage métier doivent être évalués avec EXPLAIN sur un dataset représentatif avant toute création.
- Ne pas supprimer les index déclarés inutilisés sans vérifier leur usage par les contraintes, rapports et pics de charge.

## Suite obligatoire

1. Mesurer les requêtes lentes avec des paramètres représentatifs et EXPLAIN (ANALYZE, BUFFERS) dans un environnement de recette.
2. Agréger les collections dashboard en SQL par organisation et permission, sans transmettre toutes les lignes à Node.
3. Définir un cache métier seulement après mise en place d'invalidation sur mutations et changement d'organisation.
4. Comparer p50/p75/p95 avant/après ; ne pas confondre cache hit et permission validée.
