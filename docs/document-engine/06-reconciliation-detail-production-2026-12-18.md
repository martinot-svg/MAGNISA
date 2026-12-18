# Réconciliation approfondie des migrations non rapprochées — production

**Date du contrôle :** 18 décembre 2026  
**Projet Supabase :** production MAGNISA, PostgreSQL 17  
**Méthode :** lecture seule du registre `supabase_migrations.schema_migrations`, des définitions SQL, des catalogues PostgreSQL, des politiques RLS, des privilèges et des objets Storage.  
**Portée :** les constats ci-dessous décrivent l'état observé pendant ce contrôle. Ils ne constituent pas une autorisation d'appliquer des migrations.

## 1. Synthèse

L'inventaire initial recense 19 fichiers sans correspondance directe par version ou nom dans le registre de production. Le fichier `20261031123421_legacy_loan_schedule_versions_bootstrap.sql` est explicitement local/replay-only et reste exclu de la production. Les 18 autres ont été examinés individuellement au regard du registre et des objets actuellement présents.

Résultat :
- **Effet présent / provenance à documenter :** 2 cas principaux (configuration fiscale d'onboarding et verrouillage de `fiscal_rules`).
- **Effet présent via une migration enregistrée sous un autre nom/version :** 2 cas (garde de majorité à la création d'organisation ; restriction Madagascar).
- **Effet partiel ou incomplet :** 2 cas (réconciliation signup/onboarding et garde-fous P0).
- **Effet attendu absent ou non complet :** 12 cas, dont plusieurs concernent la sécurité du stockage, l'idempotence financière, les permissions et l'intégrité multi-tenant.

La CI et le replay local réussis ne démontrent pas que ces effets sont présents dans la base de production. Le replay repart d'une base vierge et valide le contenu du dépôt, pas l'historique exact de la base active.

## 2. Classification individuelle des 18 fichiers

| Fichier non rapproché | État observé en production | Classification |
|---|---|---|
| `20261127091000_invitation_majority_gate.sql` | `respond_to_organization_invitation` vérifie l'authentification, l'e-mail confirmé et l'invitation, mais ne vérifie pas l'existence du contrôle de majorité. | **Non appliqué / effet manquant** |
| `20261127092000_company_onboarding_optional_tax_regime.sql` | La fonction `magnisa_create_onboarded_company` accepte actuellement les valeurs de régime `''`, `IR`, `IS`, `A_VERIFIER`. La fonction est présente, mais aucune provenance exacte n'a été établie. | **Effet présent / provenance inconnue** |
| `20261127095000_majority_gate_app_and_organization.sql` | `has_magnisa_signup_age_check()` existe et `create_organization` l'appelle avant création. Le registre contient notamment `20261202160000_restore_signup_majority_check_rpc`. | **Effet présent via migration ultérieure enregistrée** |
| `20261130091000_fiscal_rules_rls.sql` | `public.fiscal_rules` existe, RLS est activé et les privilèges directs observés sont limités à `postgres` et `service_role`. | **Effet présent / provenance inconnue** |
| `20261201010000_reconcile_signup_majority_and_onboarding.sql` | Les gardes de création d'organisation et le comportement de régime fiscal optionnel sont présents. En revanche, la fonction de réponse à l'invitation ne comporte toujours pas le contrôle de majorité attendu. | **Effet partiel ; réconciliation incomplète** |
| `20261201090000_nexus_governance_and_user_permissions.sql` | `public.nexus_user_permissions` et `organization_members.job_title` sont absents. `has_org_permission` utilise actuellement les permissions de rôle et ne consulte pas les overrides individuels NEXUS. | **Non appliqué / effet manquant** |
| `20261206110000_madagascar_only_organization_onboarding.sql` | Le registre contient `20261206161000_madagascar_only_organization_onboarding_forward`. Les fonctions actuelles imposent MGA et le pays MG à la création d'organisation/onboarding. | **Appliqué sous une autre version et un autre nom** |
| `20261215130000_p0_security_and_accounting_guards.sql` | Les éléments NEXUS (`nexus_user_permissions`, `job_title`) et le trigger `journal_entries_open_period_guard` sont absents. Une fonction privée de réception de marchandises existe déjà, mais sa présence seule ne prouve pas l'application de toutes les corrections P0. | **Partiellement absent ; migration P0 non démontrée comme appliquée** |
| `20261215140000_magnibox_email_history_tenant_integrity.sql` | Les politiques INSERT/UPDATE actuelles de `email_history` vérifient l'organisation et la connexion de l'utilisateur, mais pas l'appartenance au même tenant des références client, devis, facture, projet, avoir, paiement. Les clés étrangères constatées sur ces références sont simples, sans paire `organization_id`. | **Non appliqué / garde d'intégrité multi-tenant incomplète** |
| `20261215170000_magnibox_send_permission.sql` | `has_org_permission` en production ne contient pas de règle de repli `email.send`; aucune entrée `email.send` n'a été trouvée dans `role_permissions` lors du contrôle. | **Non appliqué / permission non provisionnée** |
| `20261215180000_magnibox_gmail_send_idempotency.sql` | `private.magnibox_gmail_send_requests` est absente. | **Non appliqué / effet manquant** |
| `20261215190000_nexus_project_budget_write_permissions.sql` | La table NEXUS est absente et la fonction de permissions en production n'intègre pas les overrides individuels. | **Non appliqué / dépendance NEXUS absente** |
| `20261215200000_customer_payment_fee_idempotency.sql` | `private.customer_payment_fee_idempotency` est absente. La table `payments` possède bien une clé d'idempotence et un index unique tenant-scoped pour le paiement de base. La fonction de frais actuelle retrouve ce paiement, met à jour les champs de frais puis peut insérer les écritures de frais sans registre distinct de l'opération complète. | **Non appliqué / protection d'idempotence des frais manquante** |
| `20261215210000_restore_magnibox_email_send_permission.sql` | La fonction de permissions actuelle ne comporte pas la règle `email.send` attendue et aucune permission de rôle `email.send` n'a été observée. | **Non appliqué / effet manquant** |
| `20261215220000_magnibox_gmail_draft_idempotency.sql` | `private.magnibox_gmail_draft_requests` est absente. | **Non appliqué / effet manquant** |
| `20261215230000_magnibox_gmail_rate_limit.sql` | `private.magnibox_gmail_rate_limits` est absente. | **Non appliqué / effet manquant** |
| `20261216120000_secure_public_assets_storage.sql` | Le bucket `public-assets` est public et les privilèges `anon` sur `storage.objects` autorisent INSERT et UPDATE. Huit politiques `anon` subsistent : quatre INSERT et quatre UPDATE, limitées à deux chemins vidéo de la landing page. | **Non appliqué / anomalie de sécurité à traiter en priorité** |
| `20261216140000_dashboard_monthly_sql_aggregation.sql` | `dashboard_metrics(uuid)` existe et est exécutable par `authenticated` mais pas par `anon`. Sa définition actuelle ne renvoie pas la série mensuelle `months` attendue par la migration. | **Non appliqué / optimisation mensuelle absente** |


## 3. Constats détaillés à traiter en priorité

### 3.1 Storage public — écritures anonymes encore autorisées

État observé :
- bucket `public-assets` : `public = true` ;
- privilèges de table `storage.objects` : `anon` dispose de INSERT et UPDATE ;
- politiques anonymes présentes :
  - INSERT : `temp_upload_landing_video`, `temp_upload_magnisa_hero_mp4`, `temp_upload_magnisa_hero_video`, `temp_upload_magnisa_vdera` ;
  - UPDATE : `temp_update_landing_video`, `temp_update_magnisa_hero_mp4`, `temp_update_magnisa_hero_video`, `temp_update_magnisa_vdera` ;
- les chemins autorisés par les expressions de politique sont `landing/magnisa-hero.mp4` et `landing/magnisa-hero-vdera.mp4`.

Il ne s'agit pas d'une autorisation anonyme générale sur tous les fichiers : les politiques observées sont limitées à ces chemins. Elles permettent néanmoins à un rôle anonyme de créer ou modifier les objets ciblés. La migration de durcissement doit être appliquée après vérification de la procédure légitime de publication vidéo et d'une éventuelle dépendance active.

### 3.2 Frais Mobile Money — idempotence incomplète

La base possède déjà `payments.idempotency_key` et l'index unique `payments_org_idempotency_key_unique`. Cela protège le paiement de base.

En revanche, le registre complémentaire `private.customer_payment_fee_idempotency` prévu par la migration est absent. La fonction de production `record_customer_payment_with_fee_v3` appelle `lot1_record_invoice_payment_idempotent`, puis met à jour les champs de frais et crée le mouvement/journal correspondant. Le paiement de base et la totalité de ses frais ne disposent donc pas encore du même verrou idempotent ni d'une empreinte qui interdit de réutiliser la même clé avec des paramètres de frais différents. Les index uniques et la recherche d'écriture comptable existants réduisent les doublons strictement identiques ; ils ne remplacent pas le contrôle du digest métier. Une répétition avec des paramètres différents peut notamment modifier les champs de frais d'un paiement déjà créé, provoquer une erreur d'unicité ou produire une combinaison incohérente de mouvements et de journal.

Ne pas rejouer des paiements existants pour tester ce point. Construire un test isolé sur une base de test, avec répétition concurrente de la même clé et variation volontaire du digest, avant toute correction de production.

### 3.3 Invitations — contrôle de majorité incomplet

La fonction de création d'organisation appelle bien `has_magnisa_signup_age_check()`. En revanche, la définition actuellement installée de `respond_to_organization_invitation` vérifie l'e-mail confirmé et le statut `invited`, mais ne vérifie pas le contrôle de majorité avant activation du membre.

La migration forward de réconciliation doit être examinée et appliquée de façon contrôlée. Ne pas supposer que la seule présence de la fonction de contrôle protège tous les chemins d'entrée.

### 3.4 Historique e-mail — références multi-tenant

Les politiques actuelles de `email_history` limitent la connexion e-mail à l'utilisateur et à son organisation, mais ne contrôlent pas explicitement que chaque référence métier facultative appartient au même `organization_id`. Les contraintes étrangères relevées sur `customer_id`, `quote_id`, `invoice_id`, `project_id`, `credit_note_id` et `payment_id` référencent uniquement les identifiants.

La migration dédiée ajoute les vérifications d'appartenance tenant-scoped. Avant application, vérifier les éventuelles lignes historiques incohérentes et définir une stratégie de correction sans supprimer l'historique.

## 4. Limites et précautions

- Le contrôle est un instantané du schéma et des politiques, pas un test d'exploitation des chemins HTTP/Storage.
- Aucun upload, UPDATE, paiement, envoi d'e-mail ou modification métier n'a été exécuté.
- La présence d'une fonction/table ne prouve pas que son comportement correspond au fichier de migration attendu ; les définitions doivent être comparées.
- Les 13 migrations rapprochées sous un nom/version différent restent soumises à comparaison du contenu SQL et des effets, pas seulement du registre.
- Ne pas modifier manuellement `supabase_migrations.schema_migrations`.
- Ne pas appliquer en bloc les migrations non rapprochées.
- Les migrations forward-only doivent être revues pour leur compatibilité avec l'état réel, les données existantes, les permissions et les dépendances.

## 5. Plan de remédiation proposé

1. Priorité 0 : préparer une correction ciblée des politiques Storage anonymes, avec vérification de la procédure de publication légitime.
2. Priorité 0 : préparer et tester l'idempotence complète des frais Mobile Money sur une base isolée.
3. Priorité 0 : rétablir le contrôle de majorité sur l'acceptation d'invitation.
4. Priorité 1 : installer NEXUS et ses permissions uniquement après validation du modèle d'autorisation, puis appliquer les migrations qui en dépendent dans l'ordre.
5. Priorité 1 : corriger l'intégrité multi-tenant de `email_history`.
6. Priorité 1 : vérifier les garde-fous comptables P0 et l'absence du trigger de période ouverte.
7. Priorité 2 : appliquer/valider la série mensuelle du dashboard et les migrations Gmail (idempotence, permissions, limites) avec tests fonctionnels.
8. Documenter la provenance des effets déjà présents (`fiscal_rules`, onboarding fiscal, majorité) et rapprocher le SQL des 13 migrations renommées.
9. Tester toutes les corrections sur staging ou une branche Supabase isolée, puis préparer une migration forward additive, réversible lorsque possible et approuvée.
10. Ne demander une fenêtre de production qu'après revue des résultats et plan de retour arrière.

**Décision : aucune migration de production n'est appliquée dans le cadre de cet audit.**

## 6. Contrôle complémentaire des 13 migrations avec version différente

Les 13 fichiers initialement signalés comme ayant une version de registre différente ont été rapprochés de leur entrée de production par nom normalisé. Les objets et effets principaux attendus ont été recherchés dans le schéma actif. Ils sont présents pendant le contrôle :

| Fichier du dépôt | Entrée de registre de production | Effet principal observé |
|---|---|---|
| `20261121110000_orbit_action_tasks_forward.sql` | `20261121122200` — `20261121110000_orbit_action_tasks_forward` | Tables Orbit Action tasks/comments, RLS et politiques présentes |
| `20261121120000_repair_prospect_intervention_catalog_defaults_forward.sql` | `20261121122216` — nom forward identique | RPC `list_prospect_intervention_types` présente |
| `20261127090000_signup_private_age_check.sql` | `20261128052556` — `signup_private_age_check` | Table privée `magnisa_signup_age_checks` présente |
| `20261130090000_private_user_residence.sql` | `20261128060538` — nom normalisé identique | Table privée résidence et fonctions associées présentes |
| `20261201000000_signup_private_phone.sql` | `20261128052604` — `signup_private_phone` | Table privée `magnisa_user_contact` présente |
| `20261206130000_treasury_forecast_read_model.sql` | `20261206105756` — nom identique | RPC `get_treasury_forecast` présente, exécution anon refusée |
| `20261206140000_treasury_currency_integrity.sql` | `20261206110507` — nom identique | Colonnes de devise des comptes/transferts et RPC de transfert présentes |
| `20261206150000_treasury_reconciliation_permission.sql` | `20261206110554` — nom identique | Fonction de permissions active avec contrôle `treasury.reconcile` |
| `20261206160000_financial_bank_statement_reconciliation.sql` | `20261206110611` — nom identique | Tables relevés/lignes, RPC et politiques RLS présentes |
| `20261206170000_treasury_statement_match_date_integrity.sql` | `20261206153050` — `treasury_statement_match_date_integrity` | RPC de rapprochement présente |
| `20261206180000_treasury_statement_storage_policy_qualification.sql` | `20261206154046` — `treasury_statement_storage_policy_qualification` | Politiques Storage de lecture/insertion tenant-scoped présentes |
| `20261216150000_privacy_safe_web_vitals.sql` | `20261218073119` — `privacy_safe_web_vitals` | Table de métriques et fonction de synthèse présentes, exécution anon refusée |
| `20261218090000_harden_private_stock_accounting_event.sql` | `20261218073810` — `harden_private_stock_accounting_event` | Fonction privée présente, exécution directe anon/authenticated refusée ; wrapper public authentifié présent |

**Conclusion sur ces 13 fichiers :** la différence de version ne correspond pas, pour les effets principaux contrôlés, à une absence d'installation. Ils sont enregistrés sous des versions différentes et leurs objets attendus sont observables en production. Le registre Supabase ne fournissant pas de checksum du contenu SQL, cette vérification ne prouve toutefois pas une identité octet par octet entre le fichier du dépôt et le SQL réellement exécuté. La classification retenue est donc « appliqué sous une autre version / nom rapproché, effets principaux présents », et non « checksum vérifié ».

## 7. Contrôle transversal RLS et SECURITY DEFINER

Le contrôle ciblé de l'ensemble des objets applicatifs des schémas `public` et `private` donne les résultats suivants :

- **283 fonctions SECURITY DEFINER** recensées : 241 dans `public`, 42 dans `private`.
- **0 fonction sans configuration explicite de `search_path`** dans ces deux schémas.
- **0 fonction SECURITY DEFINER du schéma `public` exécutable par `anon`** au niveau des privilèges PostgreSQL.
- Neuf fonctions SECURITY DEFINER du schéma `private` présentent un droit EXECUTE effectif pour `anon` dans le catalogue. Toutefois, `anon` ne dispose pas du privilège USAGE sur le schéma `private`, et la configuration Supabase du dépôt n'expose que `public` et `graphql_public` à l'API. Aucun endpoint RPC PostgREST direct vers ces neuf fonctions privées n'a donc été identifié par ce contrôle. Il reste recommandé de retirer explicitement les droits PUBLIC/anon sur les fonctions internes lorsque leur usage le permet, plutôt que de dépendre uniquement de l'inaccessibilité du schéma.
- **177 tables de base du schéma `public`** ont été recensées ; les 177 ont RLS activé. Aucune table de base publique sans RLS n'a été observée dans ce contrôle.

Les neuf fonctions privées concernées par le droit EXECUTE catalogué pour `anon` sont : `assign_stock_movement_bucket`, `create_org_notification`, `notify_loan_repayment_posted`, `post_stock_movement_accounting`, `unbilled_customer_return_quantity`, `validate_catalog_internal_expense_account`, `validate_fixed_asset_supplier_invoice_link`, `validate_purchase_order_internal_account` et `validate_supplier_invoice_stock_account`.

**Interprétation :** les anciens compteurs d'alertes « fonctions SECURITY DEFINER » ou « tables sans RLS » ne doivent pas être assimilés à des vulnérabilités sans examiner le schéma, l'exposition API, les droits effectifs, les chemins de recherche et les politiques. Le contrôle actuel est rassurant sur les points précis ci-dessus, mais ne remplace pas une revue fonctionnelle de chaque fonction ni un audit des schémas système/extension.

## 8. Analyse des 29 alertes « RLS activé sans politique »

L'alerte Supabase `rls_enabled_no_policy` concerne 29 tables, et non 29 tables sans RLS. Le contrôle direct des catalogues confirme :

- RLS est activé sur chacune des 29 tables ;
- aucune politique n'est définie ;
- aucune des 29 tables n'accorde directement SELECT, INSERT ou UPDATE à `anon` ou `authenticated` ;
- les privilèges de lecture/écriture relevés sont réservés au rôle serveur `service_role` ;
- les 11 tables du schéma `private` ne sont pas accessibles au rôle `anon` via USAGE du schéma.

Les tables sont donc cohérentes avec un modèle « accès serveur uniquement » au moment du contrôle. L'alerte est informative dans ce cas : l'absence de politique bloque l'accès soumis à RLS, et l'absence de privilèges clients évite de contourner cette protection. Il ne faut pas ajouter des politiques par défaut pour faire disparaître l'alerte.

La liste comprend notamment les tables privées d'identité/résidence/âge, les journaux et files MAGNIBOX, les réservations de références de reçus, les clés d'idempotence financières, les snapshots légaux de paie et `public.fiscal_rules`. Toute ouverture future à l'application cliente devra faire l'objet d'une décision et d'une politique tenant-scoped explicite.

## 9. Première qualification des 164 alertes SECURITY DEFINER authentifiées

L'advisor Supabase recense 164 fonctions SECURITY DEFINER du schéma `public` exécutables par `authenticated`. Ce signal n'est pas, à lui seul, une vulnérabilité : plusieurs fonctions sont des RPC métier volontairement exposées et doivent appliquer leurs propres contrôles d'identité, d'organisation, de permission et d'idempotence.

Un premier examen statique des définitions SQL donne :
- 164 fonctions dans le périmètre de l'advisor ;
- 118 contiennent un appel direct à `assert_org_access` ;
- 103 contiennent un appel direct à `assert_org_permission` ;
- 101 référencent directement `auth.uid()` ;
- 9 référencent directement `is_org_member`.

Ces indicateurs ne s'additionnent pas : une fonction peut contenir plusieurs contrôles. Ils ne prouvent pas non plus qu'une fonction sans appel direct est vulnérable ; elle peut déléguer à un helper, utiliser une autre vérification ou être une fonction globale/personnelle.

La classification statique complémentaire des 46 fonctions sans appel direct à `assert_org_access` est : 25 appellent directement `has_org_permission`, 17 référencent `auth.uid()`, 2 s'appuient sur `is_org_member`, et 2 délèguent à des helpers de contrôle (envoi interne MAGNIBOX et paiement MVola). La somme de ces groupes et des 118 fonctions avec `assert_org_access` couvre les 164 fonctions de l'advisor. Cette partition décrit des marqueurs de code, pas une validation complète de chaque chemin d'exécution.

**Travail restant :** revue fonction par fonction des 164 définitions, des RPC appelées en cascade, des permissions requises, de la validation de chaque identifiant tenant-scoped, des transitions métier, des contrôles d'idempotence et des tests négatifs inter-organisations. Ne pas révoquer en masse EXECUTE ni convertir en SECURITY INVOKER sans vérifier les appels applicatifs et les triggers.

Les alertes de performance restent à traiter séparément :
- 273 clés étrangères signalées sans index couvrant ;
- 46 index signalés comme inutilisés.

Ces deux listes nécessitent une vérification de couverture réelle, de fréquence d'accès, de contraintes uniques et de coûts d'écriture avant toute création/suppression d'index. Aucune modification d'index n'a été faite.

## 10. Revue ciblée de 29 RPC et helpers sensibles

Une revue ciblée des définitions SQL a porté sur 29 fonctions choisies parmi les 164 alertes et leurs helpers directs : inventaire, comptabilité, commissions/prospects, onboarding/invitations, profil personnel, paiements, MAGNIBOX interne et opérations de plateforme.

Contrôles observés dans ce sous-ensemble :
- les RPC de validation/contrepassation d'inventaire vérifient l'utilisateur connecté puis `accounting.manage`, verrouillent l'inventaire et contrôlent son état/date ;
- les RPC d'états comptables vérifient `accounting.view` et filtrent les données par organisation ;
- les RPC commissions/prospects vérifient les permissions métier (contribution, conversion, approbation, gestion de politique), puis contrôlent les identifiants avec `organization_id` ;
- `record_commission_payment` et `lot1_record_invoice_payment_idempotent` vérifient une empreinte de requête avant de retourner un résultat antérieur ;
- les fonctions d'envoi interne MAGNIBOX délèguent les contrôles à des helpers qui vérifient l'appartenance à l'organisation et les droits d'accès/lecture des boîtes ;
- les opérations de revue des demandes e-mail de plateforme vérifient le propriétaire de la plateforme et le niveau MFA `aal2` ;
- les fonctions personnelles utilisent l'identité/session de l'utilisateur connecté.

**Écart confirmé dans ce sous-ensemble :** `respond_to_organization_invitation` vérifie l'identité, l'adresse e-mail confirmée et le statut de l'invitation, mais ne vérifie pas le contrôle de majorité attendu. Ce point est déjà classé dans la section migrations.

Cette revue ciblée ne doit pas être présentée comme une certification des 164 fonctions. La revue exhaustive reste à terminer en parcourant chaque fonction, ses dépendances, ses droits effectifs et ses tests négatifs. Aucun droit EXECUTE n'a été révoqué et aucune fonction n'a été modifiée.
