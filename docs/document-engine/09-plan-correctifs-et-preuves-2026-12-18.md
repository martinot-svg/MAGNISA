# Lot de corrections documentaires, sécurité et fiscalité — 18 décembre 2026

**Branche :** `fix/document-security-fiscal-hardening-20261218`  
**Base :** `main` au commit `f07168763c78944d070de797a0e99d6dc3420a98`  
**Statut :** corrections de code et migrations préparées sur branche ; aucune migration appliquée à la production ; aucun déploiement.

## 1. Corrections de code réalisées sur la branche

- Ajout de `src/lib/documents/load-commercial-document.ts`, chargeur commun tenant-scopé pour devis et factures.
- La route PDF commerciale et la route e-mail utilisent le même chargement des données, du modèle et du snapshot.
- L'envoi e-mail échoue maintenant si une des requêtes de chargement échoue ; il ne génère plus un PDF à partir de données partielles.
- Les routes PDF commerciales et rapports rejettent les buffers vides et posent des en-têtes privés/no-store, MIME, longueur et nosniff.
- La route de rapport contrôle les erreurs de métriques, organisation, paramètres et modèle avant le rendu.
- `loadPayslip` vérifie désormais les erreurs de toutes ses lectures (bulletin, organisation, paramètres, modèle, snapshot et règles SMIE) avant de construire les données PDF/e-mail.

Ces modifications sont enregistrées dans des commits GitHub sur la branche de travail. Les tests CI doivent encore confirmer la compilation et la non-régression.

## 2. Constats de production et migrations préparées

### Storage — correction préparée

La base contient le bucket `public-assets` public, sans limite de taille ni liste MIME, ainsi que des politiques anonymes temporaires INSERT/UPDATE ciblant les vidéos de la page d'accueil.

Le fichier `20261216120000_secure_public_assets_storage.sql` existe dans le dépôt mais sa version n'apparaît pas dans le registre de migrations de production ; les politiques temporaires sont encore présentes.

Une migration forward-only est préparée :
- `20261218234600_reconcile_public_assets_storage_security.sql`
- garde le téléchargement public ;
- limite le bucket aux MP4 avec une limite de 100 MiB ;
- supprime les huit politiques anonymes temporaires ;
- vérifie après modification qu'aucune politique d'écriture anonyme ne cible encore le bucket.

### Paiements — correction préparée, dépendances vérifiées

La migration `20261215200000_customer_payment_fee_idempotency.sql` existe dans le dépôt mais n'apparaît pas dans le registre de production.

Constats lecture seule :
- la table `private.customer_payment_fee_idempotency` est absente ;
- la RPC `record_customer_payment_with_fee_v3` existe ;
- la table publique `lot1_financial_idempotency` et les fonctions comptables requises existent ;
- la RPC de base est propriétaire de postgres et n'est pas exécutable par anon.

Une migration forward-only reprenant la logique idempotente existante est préparée sous :
- `20261218234700_customer_payment_fee_idempotency_forward_repair.sql`

Elle n'a pas été appliquée. Le replay Supabase doit confirmer sa compatibilité avec l'état exact du schéma et ses dépendances.

### Invitations — audit, pas de migration supplémentaire

Les migrations `20261127000000_secure_organization_invitation_acceptance.sql` et `20261203100000_personal_budget_and_invitation_history.sql` sont enregistrées en production.

La table `organization_invitation_history` existe, RLS est activé et la politique de lecture est limitée à `user_id = auth.uid()`. Le registre contient les migrations de sécurisation et d'historisation attendues. Aucun défaut nécessitant une nouvelle migration n'a été confirmé dans les contrôles effectués ; une migration redondante serait donc injustifiée.

## 3. Architecture fiscale HT/TTC — décisions fonctionnelles validées

La configuration fiscale est définie au niveau de chaque entreprise (organisation), avec deux paramètres indépendants :

### Mode de saisie des prix
- `HT` : les prix saisis sont interprétés hors taxes ; le serveur calcule les taxes et le TTC.
- `TTC` : les prix saisis sont interprétés toutes taxes comprises ; le serveur reconstitue la base HT et les taxes selon les règles applicables.

### Mode d'affichage des montants
- `HT_ONLY` : afficher uniquement les montants hors taxes.
- `TTC_ONLY` : afficher uniquement les montants toutes taxes comprises.
- `HT_AND_TTC` : afficher les deux montants.

### Contraintes d'architecture
- Ces deux paramètres sont configurables indépendamment dans les paramètres de chaque entreprise.
- Ils ne sont pas modifiables individuellement par utilisateur ou document.
- Les formulaires, listes, aperçus, PDF, impressions et exports commerciaux doivent appliquer la configuration de l'organisation.
- Les calculs fiscaux restent autoritaires côté serveur ; les taux, exonérations, règles d'arrondi et devises ne doivent pas être codés en dur.
- À la confirmation d'un document, les paramètres et résultats fiscaux utilisés sont enregistrés dans un snapshot immuable.
- Les modifications de paramètres ne recalculent jamais les documents déjà définitifs.
- Aucun mode initial par défaut n'a encore été choisi : la migration devra préserver les comportements et modèles existants tant que la règle de reprise n'est pas explicitement définie.

### Travaux techniques restant à réaliser
1. Ajouter et valider les deux paramètres au niveau de l'organisation.
2. Auditer les formulaires et RPC existants pour identifier les calculs HT/TTC actuels.
3. Adapter les RPC de création et de confirmation pour calculer côté serveur selon le mode de saisie.
4. Enregistrer le snapshot fiscal immuable à la confirmation.
5. Adapter les formulaires, aperçus, PDF, listes et exports.
6. Tester les trois modes d'affichage, les deux modes de saisie, les remises, exonérations, arrondis et l'isolation de deux organisations.

## 4. Tests et critères de clôture

À exécuter sur la branche :
- TypeScript / lint ;
- tests unitaires et intégration ;
- migration replay Supabase depuis un schéma vierge ;
- tests d'accès multi-tenant et de permissions documents ;
- tests PDF non vide, MIME, Content-Length, téléchargement et e-mail ;
- tests de paie et de pièces jointes ;
- tests d'idempotence paiement, concurrence et rejeu ;
- tests d'acceptation/refus d'invitation et de lecture de l'historique ;
- tests fiscaux HT/TTC, remises, exonérations, arrondis, commandes et snapshots.

**Critère de clôture :** aucun déploiement ni changement de production avant réussite des contrôles, revue des migrations forward-only et validation de la configuration fiscale d'organisation.
