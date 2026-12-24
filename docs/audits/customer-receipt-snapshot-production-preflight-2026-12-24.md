# Préflight production — snapshot du solde des reçus

Date : 2026-12-24  
Projet Supabase : `pmlzirobpdlzsrvtkvir`

## État observé en lecture seule

- La migration `20261224180000_customer_receipt_balance_snapshot` est présente dans le dépôt.
- Sa version n'apparaît pas dans le registre des migrations retourné par Supabase en production.
- La colonne `customer_payment_receipts.remaining_balance_at_issue` est absente du schéma public interrogé.
- La table contient 2 reçus : 0 reçu orphelin, 0 paiement sans facture, 0 incohérence d'organisation et 0 reçu associé à un paiement annulé/inversé/void.
- Aucune ligne financière individuelle ni donnée personnelle n'a été extraite.

## Contrôle technique

La migration ajoute un snapshot de solde, reconstruit les valeurs historiques, impose NOT NULL et ajoute un trigger de capture/immutabilité. Le rejeu CI local et le contrat SQL dédié ont réussi.

## Décision

Aucune migration de production, écriture de données ou déploiement n'a été effectué. L'application reste conditionnée à une sauvegarde restaurable vérifiée et à un préflight immédiatement avant exécution.
