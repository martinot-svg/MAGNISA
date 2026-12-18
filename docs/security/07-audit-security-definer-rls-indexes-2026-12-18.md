# Audit complémentaire — fonctions privilégiées, RLS et index (production)

**Date :** 18 décembre 2026  
**Méthode :** Supabase get_issues + requêtes SQL en lecture seule sur les catalogues PostgreSQL, les privilèges, les définitions des fonctions et les statistiques d'index.  
**Aucune modification de schéma ou de données effectuée.**

## 1. Résumé des signaux Supabase

Le rapport Supabase recense notamment :
- 164 fonctions `SECURITY DEFINER` exécutables par le rôle `authenticated` ;
- 29 tables RLS sans politique ;
- 273 clés étrangères sans index couvrant ;
- 46 index signalés comme inutilisés ;
- la protection contre les mots de passe compromis est désactivée dans Supabase Auth.

Ces nombres sont des alertes de lint et non des vulnérabilités confirmées. La revue ci-dessous vérifie les privilèges et les protections observables.

## 2. Fonctions SECURITY DEFINER

### 2.1 Comptage global et exposition

Sur le schéma `public`, le contrôle PostgreSQL a trouvé :
- 241 fonctions `SECURITY DEFINER` ;
- 164 exécutables par `authenticated` ;
- 0 exécutable par `anon` ;
- 241 avec un paramètre `search_path` explicite dans `proconfig`.

Le signal `authenticated_security_definer_function_executable` ne démontre donc pas, à lui seul, une exposition anonyme.

### 2.2 Contrôles d'identité relevés sur les 164 fonctions signalées

Analyse statique des définitions installées :
- 101 contiennent un contrôle direct `auth.uid()` ;
- 58 appellent `assert_org_access` ;
- 1 appelle `has_org_permission` ;
- 4 ne correspondent pas à ces motifs textuels directs et ont été examinées séparément.

Les fonctions centrales observées :
- `assert_org_access(p_org)` refuse si `auth.uid()` est NULL ou si aucun membre actif ne correspond au couple utilisateur/organisation ;
- `has_org_permission(p_org, permission)` refuse si `auth.uid()` est NULL, vérifie l'appartenance active, puis évalue la permission ;
- `assert_org_permission` délègue à `has_org_permission`.

Les quatre fonctions sans contrôle textuel direct sont :
- `magnibox_has_internal_reader` : délègue à `is_org_member`, qui compare explicitement `auth.uid()` à un membre actif ;
- `magnibox_list_deliverable_mailboxes` : appelle `is_org_member` et le contrôle de lecture ;
- `magnibox_send_internal_message` : appelle `magnibox_can_send_internal`, qui contrôle les droits d'envoi et de lecture par boîte ;
- `record_mvola_invoice_payment_with_fee_option` : délègue l'enregistrement à `lot1_record_invoice_payment_idempotent`, qui appelle `assert_org_access` et `assert_org_permission('payments.record')`.

**Conclusion provisoire :** aucune exposition à `anon` n'a été observée dans ces 241 fonctions publiques et les chemins indirects des 4 fonctions atypiques examinées aboutissent à des contrôles d'appartenance/permission. Les 164 avertissements restent à traiter par revue fonctionnelle, mais il serait dangereux de révoquer globalement EXECUTE ou de remplacer globalement SECURITY DEFINER par SECURITY INVOKER : les RPC métier utilisent ces privilèges pour appliquer les contrôles et effectuer des écritures atomiques.

**Réserve :** l'analyse des 164 corps SQL est une classification statique des garde-fous et non une preuve formelle que chaque règle métier est correcte. Il faut tester les RPC par matrice de rôles, organisation propriétaire, organisation étrangère, membre inactif, utilisateur non connecté et paramètres malformés. Les fonctions de paiement, paie, comptabilité, clôture, documents et gestion des rôles doivent être priorisées.

## 3. Tables RLS sans politique

Le linter rapporte 29 tables :
- 18 dans `public` ;
- 11 dans `private`.

Pour les 18 tables du schéma `public` vérifiées, les privilèges directs suivants sont absents pour `anon` et `authenticated` :
- SELECT ;
- INSERT ;
- UPDATE.

La requête a confirmé zéro table de cette liste avec un privilège direct de lecture/écriture pour ces deux rôles. Les 11 tables `private` doivent également rester non exposées par la Data API.

**Conclusion :** RLS activé sans politique est un refus par défaut, pas une faille automatique. Ne pas créer de politiques permissives uniquement pour faire disparaître le linter. Confirmer les accès nécessaires par `service_role`/backend et les tests fonctionnels, puis conserver les tables internes fermées aux clients.

## 4. Clés étrangères sans index couvrant

Le linter Supabase rapporte 273 cas. Une requête indépendante sur les schémas `public` et `private` a retrouvé 230 clés étrangères sans index couvrant dans `public` et 2 dans `private` avec la méthode de correspondance utilisée. L'écart avec le total du linter indique que les périmètres/méthodes de calcul ne sont pas strictement identiques ; le chiffre du linter doit rester le signal global de référence jusqu'à une réconciliation exhaustive.

Les priorités de revue :
1. clés étrangères sur les tables volumineuses et fréquemment modifiées ;
2. clés composées incluant `organization_id` ;
3. références utilisées dans les jointures et filtres des écrans à forte fréquence ;
4. clés étrangères de paiements, factures, écritures comptables, stocks et paie ;
5. colonnes de suppression en cascade ou de mise à jour fréquente.

Ne pas ajouter un index à chaque clé étrangère sans analyse : certains index composites existants couvrent déjà les préfixes utiles ; les index supplémentaires ont un coût d'écriture, de stockage et de maintenance. Valider les candidats avec plans `EXPLAIN (ANALYZE, BUFFERS)` sur staging et données représentatives.

## 5. Index signalés comme inutilisés

Le linter recense 46 index. Le contrôle des statistiques a identifié dans `public` plusieurs index avec `idx_scan = 0), notamment :
- index uniques ou de clé primaire sur des tables encore très petites ;
- index de référence Magnisa ;
- index liés aux fournisseurs, paie, projets et immobilisations ;
- index d'intégrité métier.

Les statistiques sont cumulatives depuis le dernier reset/statistiques disponibles et ne représentent pas nécessairement un cycle complet d'utilisation. L'absence de scans peut aussi être normale pour un index de contrainte unique, une fonctionnalité rarement utilisée ou une table nouvellement créée.

**Aucune suppression d'index ne doit être faite sur la seule base du signal `unused_index`.** Il faut d'abord relever `pg_stat_database.stats_reset`, le volume et la croissance des tables, vérifier les contraintes associées, les requêtes planifiées, puis comparer les plans et coûts d'écriture.

## 6. Auth — protection contre les mots de passe compromis

Supabase signale que la protection contre les mots de passe compromis (vérification Have I Been Pwned) est désactivée.

Action recommandée : activer le contrôle dans les paramètres Auth du projet après validation de la politique de mot de passe et de l'expérience utilisateur. Ce réglage est indépendant du SQL de l'application ; ne pas le modifier sans approbation explicite et contrôle des paramètres d'authentification.

## 7. Plan d'action

1. Conserver les fonctions `SECURITY DEFINER` tant que les matrices d'accès n'ont pas été testées ; ne pas faire de révocation massive.
2. Ajouter des tests négatifs multi-tenant et multi-rôles pour les RPC à risque financier et administratif.
3. Confirmer que les tables RLS sans politique restent non exposées et que les traitements serveur disposent uniquement des accès nécessaires.
4. Construire une matrice des 273 clés étrangères avec index couvrant, volumétrie, requêtes et coût de maintenance.
5. Classer les 46 index inutilisés : contrainte/unique, primaire, index métier, index candidat à suppression après mesure.
6. Proposer l'activation de la protection contre les mots de passe compromis dans Auth, après validation produit.
7. Documenter les corrections dans des migrations forward-only testées sur staging, puis demander une autorisation explicite avant toute intervention de production.

**Statut : audit en lecture seule. Aucune migration, aucun privilège, aucune politique RLS, aucun index et aucun paramètre Auth n'ont été modifiés.**
