# MAGNISA — Audit des paiements, reçus et remboursements
**Référence :** cahier des charges fonctionnel et technique MAGNISA v1.0  
**Date de contrôle :** 24 décembre 2026  
**Périmètre :** factures clients, paiements, reçus, remboursements, trésorerie, paramètres d’entreprise et historique des communications.

## 1. Méthode et limites
Audit statique du dépôt (branche par défaut consultée) et inspection SQL en lecture seule du schéma Supabase de production, projet `pmlzirobpdlzsrvtkvir`. Aucune donnée personnelle de paiement n'a été extraite. Aucune écriture SQL, migration, modification de données, fusion ou mise en production n'a été effectuée.

Les constats « absent » signifient absent du schéma ou du code inspecté, pas nécessairement absence de toute procédure manuelle externe. Les tests d'impression physique et la restauration de sauvegarde ne sont pas réalisés à ce stade.

## 2. Éléments existants confirmés
- Paiement client atomique via `record_customer_payment_with_receipt_v1`, qui s'appuie sur le traitement idempotent `record_customer_payment_with_fee_v3`.
- Verrouillage de la facture et du compte financier, contrôle du montant positif et du solde dû, mise à jour du compte, transaction de trésorerie, écriture comptable et événement d'audit.
- Unicité du reçu par paiement et par numéro au niveau de `customer_payment_receipts`; numérotation REC séquencée par entreprise et année.
- Reçu généré automatiquement dans le même flux transactionnel que le paiement; les liens PDF privés et partagés réutilisent le reçu existant.
- Contrôle de l'organisation et permissions `payments.record`, `treasury.view`, `documents.export` et `documents.print` dans les parcours inspectés.
- Partage PDF via jeton aléatoire, stockage du hash SHA-256 et RPC de résolution; lien expiré/révoqué renvoie une réponse indisponible.
- Paramètres d'entreprise existants : identité légale/commerciale, logo, adresse, téléphone, email, NIF, STAT, slogan, couleurs, police, thème documentaire, signature et cachet.
- Formulaire de paiement demande le nom du remettant; CIN est facultative. Les moyens virement, espèces, Mobile Money, chèque, carte et autre sont prévus, avec champs conditionnels.
- Des tests Vitest couvrent la génération PDF sur plusieurs cas et l'unicité de page, mais pas les critères visuels/linguistiques complets du cahier.

## 3. Écarts et risques confirmés

### 3.1 Reçu PDF
Fichier principal : `src/lib/pdf/payment-receipt.tsx`.
- Format 100 × 60 mm existant.
- Marges actuelles : 1,8 mm, au lieu de 3 mm.
- En-tête à trois zones (entreprise, bloc titre, remettant), au lieu de deux colonnes.
- Logo affiché seul au-dessus du nom; le cahier demande logo à côté du nom.
- Titre et numéro sur deux lignes, au lieu de la même ligne.
- Montant en lettres suivi de sa répétition numérique : non conforme.
- Absence des libellés « PAIEMENT PARTIEL » / « PAIEMENT INTÉGRAL ».
- Le solde restant est affiché numériquement si positif, mais il faut valider le solde historique au moment d'émission.
- Langue du reçu codée en français; aucun paramètre de langue n'a été trouvé dans `company_settings`.
- Slogan actuellement rendu comme « Merci pour votre confiance ! » de façon fixe, et non comme slogan d'entreprise facultatif.
- Aucun QR de vérification publique n'est intégré au reçu.
- Les modes haute qualité et thermique ne sont pas distingués.
- Les deux routes PDF relisent les paramètres d'entreprise actuels : une reconstruction strictement historique du PDF après changement de branding n'est pas garantie.

### 3.2 Données de reçu et historique
- La table `customer_payment_receipts` contient l'identifiant, numéro, date d'émission, remettant, détails et auteur; aucune table de versions de reçus n'a été identifiée dans le schéma public.
- **Écart de déploiement bloquant :** le schéma Supabase de production inspecté ne contient pas `remaining_balance_at_issue`, alors que le code des routes PDF consultées lit cette colonne et que le correctif correspondant à la PR #667 est désormais intégré à la branche principale, mais n'est pas encore reflété dans le schéma de production interrogé. Le correctif ne peut pas être considéré comme appliqué à la base tant que migration, préflight, sauvegarde et contrôle post-migration ne sont pas établis.
- La vue d'archive actuelle liste les reçus, mais le filtrage complet par période, montant, statut valide/annulé et recherche multi-critères n'est pas démontré.
- L'accès partagé expose un PDF complet via jeton. Ce mécanisme est distinct d'une page QR publique à divulgation minimale.

### 3.3 Paiements, annulations et justificatifs
- Le schéma `payments` contient les données de paiement, la référence, le statut, l'idempotency key, le remettant et les détails JSON.
- La liste des fonctions SQL de production ne montre pas de RPC dédiée d'annulation de paiement client; seules les annulations de facture, devis, commande et autres objets sont visibles.
- Aucun champ dédié de motif/date/auteur d'annulation de paiement n'a été identifié dans `payments`.
- Aucun stockage ou table de versions de pièces justificatives spécifiquement rattachés aux paiements n'a été identifié lors de la recherche ciblée. Cela doit être confirmé sur l'ensemble des buckets/policies avant toute conclusion définitive.
- Le formulaire actuel collecte les champs transactionnels, mais aucun upload de justificatif n'est visible dans le formulaire de paiement inspecté.

### 3.4 Remboursements
- Le schéma dispose de `credit_notes` et `credit_note_refunds`, liés aux avoirs clients.
- `record_customer_credit_note_refund` vérifie les droits, l'idempotence, verrouille l'avoir et le compte, plafonne le remboursement au solde remboursable, vérifie le solde du compte et crée immédiatement la transaction de trésorerie et l'écriture comptable.
- Ce flux n'est pas un workflow de demande puis d'exécution différée. Il ne satisfait donc pas la règle du cahier « décaissement en trésorerie uniquement après envoi réel ».
- Aucun document de remboursement autonome `REM-YYYY-0001`, ni table de remboursement direct de paiement avec statuts métier « Enregistré » / « Remboursé » et états techniques Pending/Executed/Failed, n'a été identifié.
- La logique d'avoir et le remboursement direct d'un paiement doivent rester distincts; leur rapprochement comptable devra gérer explicitement le montant conservé après remboursement partiel.

### 3.5 Paramètres et emails
- Paramètres de branding déjà disponibles, dont le slogan et les couleurs; le langage FR/EN du reçu n'est pas un paramètre trouvé.
- `email_history` contient un lien possible vers `payment_id`, destinataires, CC, sujet, pièce jointe et date; ce n'est pas en soi une implémentation complète de l'envoi de reçu avec prévisualisation, modèle éditable et reprise idempotente.
- Le contrôle d'envoi de reçu doit être vérifié dans le parcours email dédié avant de réutiliser l'historique générique.

## 4. Contrôles de production en lecture seule
Inspection de `information_schema.columns` pour `payments`, `customer_payment_receipts`, `credit_notes`, `credit_note_refunds`, `company_settings`, `email_history` et `financial_transactions`; inspection des signatures des fonctions publiques liées aux paiements, reçus, annulations et remboursements.
- `remaining_balance_at_issue` : absent du schéma interrogé.
- Champs de version/archivage de reçu : non présents dans les colonnes inspectées de `customer_payment_receipts`.
- Table de remboursement direct de paiement : non identifiée.
- RPC dédiée d'annulation de paiement : non identifiée.
- Les paramètres de langue pour les reçus : non identifiés dans `company_settings`.

## 5. Décisions d'architecture recommandées
1. Conserver `payments` comme source financière et `customer_payment_receipts` comme document associé, jamais comme mouvement comptable.
2. Ajouter un snapshot immuable au moment d'émission (solde, langue, libellés, identité/branding utiles, empreinte du PDF) et une table de versions pour les corrections autorisées; le numéro REC ne change pas.
3. Séparer le statut financier du paiement de l'état documentaire du reçu; une annulation conserve le reçu et le marque invalide, sans le supprimer.
4. Introduire un workflow de remboursement lié au paiement/à la facture, avec demande idempotente, approbation/exécution explicite, preuve de décaissement, et création du mouvement de trésorerie uniquement lors de l'exécution confirmée.
5. Conserver séparément le remboursement d'un avoir client. Documenter le traitement du montant conservé et l'écriture de contrepassation avant migration.
6. Créer une page de vérification QR publique avec jeton non devinable et réponse minimale (numéro, émetteur, date, montant, devise, validité); aucun nom, CIN, client ou donnée sensible.
7. Ajouter les pièces justificatives dans un bucket privé, avec métadonnées, validation MIME/signature, limites, versions, droits par organisation et audit.
8. Ajouter un paramètre explicite FR/EN pour les documents; MGA sans conversion et sans décimales inutiles, devise étrangère dans sa propre unité.
9. Produire les modes PDF haute qualité et thermique depuis un même modèle métier, puis tester le rendu réel à l'échelle.

## 6. Ordre d'implémentation
- P0 : résoudre le décalage code/base de `remaining_balance_at_issue` et vérifier la migration PR associée; aucun déploiement sans préflight et sauvegarde validés.
- P1 : contrat de données et migration additive pour snapshots, versions et langue; préserver les numéros et historiques.
- P2 : refonte du PDF 100 × 60 mm, QR public à données minimales, historique de versions.
- P3 : annulation de paiement avec raison obligatoire, journal d'audit, règles temporelles et recalcul de facture.
- P4 : workflow de remboursement différé, états et document REM, règles comptables du montant conservé.
- P5 : pièces justificatives, envoi email, archive et filtres.
- P6 : tests d'intégration, concurrence/idempotence, sécurité multi-tenant, impression, restauration et déploiement contrôlé.

## 7. Conditions de sortie
Aucune migration de production avant : revue des migrations existantes, validation du replay local/CI, sauvegarde vérifiée et restaurable, comparaison des schémas, plan de rollback, tests d'intégrité financière et autorisation explicite de la phase de déploiement. Ne jamais désactiver les garde-fous ou inventer des données de test dans la production.
