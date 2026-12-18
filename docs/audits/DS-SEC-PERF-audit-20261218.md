# MAGNISA — audit sécurité, index et observabilité (18 décembre 2026)

## Périmètre et limites

Audit en lecture seule du projet Supabase de production. Aucune donnée, politique, fonction, permission, configuration ou migration de production n'a été modifiée pendant l'audit. Les statistiques PostgreSQL dépendent de la période depuis le dernier reset et les estimations de lignes ne remplacent pas un benchmark sur une volumétrie représentative.

## Fonctions SECURITY DEFINER

- 280 fonctions dans `public`, dont 239 SECURITY DEFINER.
- 162 fonctions SECURITY DEFINER du schéma `public` accordent EXECUTE à `authenticated`.
- Le contrôle statique des 162 définitions a identifié 160 fonctions avec un contrôle explicite d'identité, d'appartenance ou de permission ; les deux cas sans motif direct ont été suivis jusqu'à leurs fonctions d'autorisation (`magnibox_can_send_internal` et `lot1_record_invoice_payment_idempotent`) et vérifiés.
- Les fonctions de profil personnel `claim_magnisa_identity*` et `update_magnisa_user_residence` opèrent sur l'identité issue de `auth.uid()`, et non sur un identifiant d'organisation fourni par l'appelant.
- Une anomalie directe a été confirmée : `private.process_stock_accounting_event` était exécutable par `authenticated`, alors que le schéma `private` lui-même était utilisable par ce rôle. L'implémentation privée ne vérifiait pas l'appelant. Le wrapper public appliquait déjà `is_org_member`, `assert_org_access` et `accounting.manage`, mais le chemin privé direct contournait ces contrôles.
- Correction proposée dans `20261218090000_harden_private_stock_accounting_event.sql` : le wrapper public devient SECURITY DEFINER avec search_path fixe et conserve ses vérifications ; EXECUTE est révoqué sur l'implémentation privée pour PUBLIC, anon et authenticated ; le contrat SQL vérifie les privilèges attendus.

La migration doit être rejouée en CI puis appliquée en production seulement après autorisation distincte.

## RLS

- 176 tables publiques ont RLS activée ; aucune table publique inspectée n'avait RLS désactivée.
- 18 tables RLS n'avaient aucune politique. Pour chacune, les privilèges directs SELECT et INSERT des rôles `anon` et `authenticated` étaient refusés.
- Ces tables sont donc en refus par défaut pour les rôles clients ; aucune politique générique n'a été ajoutée. Le besoin d'accès doit être établi par table et par fonction métier avant toute ouverture.

## Clés étrangères et index

- 510 clés étrangères publiques recensées.
- 271 n'ont pas d'index dont le préfixe B-tree correspond exactement aux colonnes de la clé étrangère dans le même ordre. Ce contrôle est plus strict qu'une simple comparaison d'ensemble de colonnes.
- 619 index sont suivis par `pg_stat_user_indexes` ; 292 ont `idx_scan = 0` dans la fenêtre statistique courante.
- Parmi ces 292, 248 sont uniques et 102 sont des index primaires (catégories qui se recouvrent) ; 71 sont partiels. Leur absence de scans ne justifie pas leur suppression : plusieurs protègent des contraintes d'unicité ou des invariants métier.
- Les index non utilisés représentent environ 3,4 Mo dans les statistiques consultées.
- Les statistiques de tables montrent actuellement des volumes estimés faibles sur plusieurs tables comptables et de stock. Le contrôle `pg_stat_statements` a néanmoins relevé une lecture de `journal_entry_lines` répétée (47 appels, moyenne observée d'environ 46,75 ms). Ce cas est candidat à un plan d'exécution dédié et à une mesure après pagination ; aucune création d'index n'est appliquée sans plan réel, volumétrie et mesure comparative.

Aucun index n'a été supprimé ou créé en production pendant cet audit.

## Web Vitals

- Le code de collecte respectueux de la vie privée et le endpoint RUM ont été intégrés via la PR #600, dont CI et rejeu de migrations ont réussi.
- La table `public.performance_metrics` et la table `public.web_vitals` sont absentes de la base consultée. Les p50/p75/p95 de production ne peuvent donc pas être calculés.
- La migration `20261216150000_privacy_safe_web_vitals.sql` doit être validée puis appliquée avec autorisation de production avant toute mesure réelle.

## Mobile physique

Les tests responsive CI ne remplacent pas les tests sur appareils physiques. Les essais iOS/Android sur appareils réels, tailles d'écran et réseaux mobiles restent à effectuer par l'équipe disposant des appareils.

## Décisions

1. Corriger l'accès direct à l'implémentation privée du traitement comptable des stocks.
2. Ne pas ouvrir les 18 tables RLS sans politique : les privilèges client sont actuellement refusés.
3. Ne pas supprimer les 292 index sans scans statistiques.
4. Ne pas créer les 271 index FK en masse ; prioriser avec EXPLAIN (ANALYZE, BUFFERS), volume réel et comparaison.
5. Ne pas appliquer les migrations de télémétrie en production sans autorisation explicite.
6. Ne pas certifier les tests mobiles avant exécution sur appareils physiques.
