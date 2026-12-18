# Réconciliation du registre Supabase — état initial

**Date de comparaison :** 18 décembre 2026  
**Dépôt :** `martinot-svg/MAGNISA`, branche `main`, commit `b582020d83abf6f20ec73339976d681eac8cf2de`  
**Base :** projet Supabase de production consulté en lecture seule.

## 1. Résultat de la comparaison

- Fichiers SQL de migration actifs recensés dans le dépôt : **323**.
- Versions de migration présentes dans le registre Supabase : **304**.
- Fichiers rapprochés d'une entrée du registre par version ou nom normalisé : **304**.
- Fichiers sans correspondance directe par version ou nom : **19**.
- Parmi les 304 rapprochements, **13** utilisent une version différente de leur préfixe de fichier mais un nom correspondant.

Cette comparaison rapproche les noms et versions. Elle ne prouve pas que le contenu SQL du fichier est strictement identique au contenu exécuté. Une comparaison du SQL et du schéma effectif reste nécessaire.

## 2. Fichiers avec version différente mais nom rapproché

Les 13 fichiers ci-dessous ont une correspondance de nom dans le registre, mais pas de correspondance de leur préfixe de version :

- `20261121110000_orbit_action_tasks_forward.sql`
- `20261121120000_repair_prospect_intervention_catalog_defaults_forward.sql`
- `20261127090000_signup_private_age_check.sql`
- `20261130090000_private_user_residence.sql`
- `20261201000000_signup_private_phone.sql`
- `20261206130000_treasury_forecast_read_model.sql`
- `20261206140000_treasury_currency_integrity.sql`
- `20261206150000_treasury_reconciliation_permission.sql`
- `20261206160000_financial_bank_statement_reconciliation.sql`
- `20261206170000_treasury_statement_match_date_integrity.sql`
- `20261206180000_treasury_statement_storage_policy_qualification.sql`
- `20261216150000_privacy_safe_web_vitals.sql`
- `20261218090000_harden_private_stock_accounting_event.sql`

**Action :** vérifier pour chacun le nom/version réellement enregistré et comparer le contenu SQL, les objets créés/modifiés et les effets constatés dans le schéma.

## 3. Fichiers sans correspondance directe

Les 19 fichiers suivants n'ont pas été rapprochés d'une entrée du registre par version ou nom normalisé :

- `20261031123421_legacy_loan_schedule_versions_bootstrap.sql`
- `20261127091000_invitation_majority_gate.sql`
- `20261127092000_company_onboarding_optional_tax_regime.sql`
- `20261127095000_majority_gate_app_and_organization.sql`
- `20261130091000_fiscal_rules_rls.sql`
- `20261201010000_reconcile_signup_majority_and_onboarding.sql`
- `20261201090000_nexus_governance_and_user_permissions.sql`
- `20261206110000_madagascar_only_organization_onboarding.sql`
- `20261215130000_p0_security_and_accounting_guards.sql`
- `20261215140000_magnibox_email_history_tenant_integrity.sql`
- `20261215170000_magnibox_send_permission.sql`
- `20261215180000_magnibox_gmail_send_idempotency.sql`
- `20261215190000_nexus_project_budget_write_permissions.sql`
- `20261215200000_customer_payment_fee_idempotency.sql`
- `20261215210000_restore_magnibox_email_send_permission.sql`
- `20261215220000_magnibox_gmail_draft_idempotency.sql`
- `20261215230000_magnibox_gmail_rate_limit.sql`
- `20261216120000_secure_public_assets_storage.sql`
- `20261216140000_dashboard_monthly_sql_aggregation.sql`

### 3.1 Exclusion explicite

`20261031123421_legacy_loan_schedule_versions_bootstrap.sql` se décrit explicitement comme une restauration locale destinée au replay local et indique qu'elle ne doit jamais être déployée en production. Elle doit rester exclue du déploiement production conformément à son manifeste de replay.

### 3.2 Fichiers potentiellement remplacés ou regroupés

Certains fichiers non rapprochés déclarent eux-mêmes être remplacés, réconciliés ou forward-only, ou leurs fonctions semblent couvertes par des migrations ultérieures enregistrées. Exemples à confirmer par comparaison SQL :
- contrôle d'invitation/majorité et création d'organisation ;
- réconciliation des fonctions d'inscription et d'onboarding ;
- restriction Madagascar de la création d'organisation ;
- garde-fous de permissions NEXUS et sécurité P0.

Ne pas considérer ces fichiers comme « à exécuter » sans vérifier les migrations ultérieures et l'état réel des fonctions, tables, contraintes et permissions.

### 3.3 Point de vigilance confirmé

La table `public.fiscal_rules` existe en production, RLS est activé et les privilèges directs observés sont limités à `postgres` et `service_role`. Le fichier `20261130091000_fiscal_rules_rls.sql` n'a toutefois pas de correspondance directe dans le registre par version ou nom. L'effet semble présent ; il faut identifier par quelle migration ou intervention il a été introduit et documenter cette provenance.

La table `public.nexus_user_permissions` n'a pas été trouvée dans le contrôle ciblé de production, alors que les fichiers NEXUS/P0 non rapprochés décrivent sa création. Ce point nécessite une vérification approfondie avant de conclure à une absence fonctionnelle ou de lancer une migration.

## 4. Plan de réconciliation sans risque

1. Sauvegarder/exporter le registre des migrations et les définitions des objets concernés.
2. Comparer les 13 fichiers à version renommée avec les entrées exactes du registre.
3. Pour chacun des 18 autres fichiers non explicitement local-only, rechercher les mêmes objets et effets dans les migrations ultérieures et le schéma actuel.
4. Classer chaque fichier dans une seule catégorie :
   - appliqué sous une autre version ;
   - remplacé par une migration forward ;
   - effet déjà présent mais provenance inconnue ;
   - migration réellement non appliquée ;
   - local-only / replay-only ;
   - obsolète ou abandonné.
5. Vérifier les dépendances, données existantes, politiques et privilèges avant toute correction.
6. Produire un plan de réconciliation versionné, approuvé et testé sur une copie/staging.
7. Ne jamais rejouer en bloc les 19 fichiers et ne jamais modifier manuellement le registre pour masquer un écart.

## 5. Décision de sécurité

**Aucune migration de production n'est autorisée sur la seule base de cette comparaison.** Le résultat est un inventaire de dérive à examiner, pas une liste d'ordres d'exécution.
