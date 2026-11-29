# NEXUS — Gouvernance des rôles et permissions

## Principes

NEXUS est la couche de gouvernance et de présentation des accès de MAGNISA. Il réutilise les 11 rôles techniques historiques et le moteur central existant ; il ne les remplace pas.

Le niveau NEXUS est une classification hiérarchique et visuelle. Il ne confère jamais de permission par lui-même.

## Classification des rôles historiques

| Niveau | Rôles techniques |
| --- | --- |
| SOVEREIGN | owner |
| GOVERNOR | admin |
| COMMANDER | director, finance_manager |
| OPERATOR | accountant, sales, cashier, hr, employee |
| OBSERVER | auditor, viewer |

Les badges sont des cercles colorés avec icône blanche : couronne dorée, bouclier bleu, médaille violette, outil opérationnel vert et œil gris.

## Fonction professionnelle

La fonction affichée (ex. assistant administratif, gestionnaire de stock, caissier, commercial, Business Developer, prospecteur, responsable marketing) est une donnée descriptive indépendante du rôle technique. Elle est enregistrée dans `organization_members.job_title` et ne modifie aucun droit.

## Résolution des permissions

Pour les rôles non propriétaires, l'ordre de résolution est :

1. Permission individuelle explicite NEXUS, si elle existe.
2. Surcharge de permission du rôle dans `role_permissions`, si elle existe.
3. Permissions par défaut du moteur MAGNISA.

L'absence de surcharge individuelle signifie « hériter du rôle ». Une décision individuelle « refuser » bloque l'accès. Une décision « autoriser » ne peut être créée que si l'administrateur qui la configure possède déjà cette permission.

Les opérations `commissions.approve` et `commissions.pay` restent limitées aux rôles historiques `finance_manager` et `accountant`, même si une autre permission individuelle est configurée.

Le propriétaire conserve la protection historique de son rôle. Les accès restent soumis aux contrôles côté serveur et aux politiques RLS Supabase.

## Données et sécurité

- `organization_members.job_title` : libellé métier, facultatif.
- `nexus_user_permissions` : décision individuelle par organisation, utilisateur et clé de permission.
- Les écritures individuelles passent par `nexus_set_user_permission`.
- Cette RPC vérifie l'appartenance, `users.manage`, le membre cible actif et l'autorité du demandeur avant d'enregistrer une autorisation.
- Les décisions sont historisées via `audit_event`.
- Les données restent isolées par organisation.

## Limites de ce lot

Ce lot intègre les cinq niveaux, les badges, l'affichage des fonctions, les surcharges de permissions par rôle et par utilisateur. Il ne crée pas de nouveaux rôles techniques libres : les profils personnalisés sont représentés par les rôles historiques et leurs surcharges de permissions. Toute extension à des rôles techniques entièrement définis par l'organisation nécessitera une migration séparée des gardes, RPC et politiques RLS qui attendent actuellement les onze rôles connus.
