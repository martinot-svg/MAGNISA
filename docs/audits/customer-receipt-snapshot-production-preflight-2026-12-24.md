# Préflight production — snapshot du solde des reçus

Date : 2026-12-24  
Projet Supabase : `pmlzirobpdlzsrvtkvir`

## État observé en lecture seule

- La migration `20261224180000_customer_receipt_balance_snapshot` est présente dans le dépôt `main`.
- Sa version n'apparaît pas dans le registre des migrations retourné par Supabase en production.
- La colonne `customer_payment_receipts.remaining_balance_at_issue` est absente du schéma public interrogé.
- La table contient 2 reçus.
- 0 reçu orphelin (aucun paiement associé).
- 0 paiement sans facture associée.
- 0 incohérence d'organisation entre paiement et facture.
- 0 reçu lié à un paiement dont le statut est annulé, inversé ou void.

Les requêtes n'ont retourné aucune donnée personnelle ou ligne financière individuelle.

## Contrôle technique de la migration

La migration ajoute une colonne snapshot, reconstruit les soldes historiques à partir des paiements ordonnés, impose DEFAULT 0 et NOT NULL, puis ajoute un trigger qui capture le solde au moment de l'émission et empêche sa modification ultérieure.

La migration doit être appliquée après vérification d'une sauvegarde restaurable et d'un préflight immédiatement avant exécution. Le CI local a déjà rejoué les migrations avec succès.

## Contrôle CI ajouté

Le fichier `supabase/tests/customer-payment-receipt-contract.sql` vérifie notamment :
- existence de la colonne snapshot non nullable ;
- présence du trigger d'immuabilité ;
- RLS et contraintes d'unicité ;
- atomicité de l'enregistrement paiement + reçu ;
- permissions de la RPC.

Le workflow de rejeu Supabase appelle désormais explicitement ce contrat, afin qu'il ne reste pas seulement un fichier de test non exécuté.

## Décision

Aucune migration de production, écriture de données, fusion ou déploiement n'a été effectué pendant ce préflight. Le changement reste soumis aux workflows CI et au contrôle de sauvegarde/restauration avant toute opération de production.
