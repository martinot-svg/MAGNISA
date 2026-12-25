# MAGNISA — Remboursements de paiements clients

## Périmètre

Ce flux concerne le remboursement d'un encaissement client déjà confirmé ou rapproché. Il est distinct du remboursement d'un avoir client existant.

## Cycle opérationnel

1. **Demande enregistrée** — un utilisateur disposant de `payments.record` saisit le montant, le mode, la référence et le motif. Le RPC verrouille le paiement et la facture, vérifie les montants déjà remboursés et réserve les demandes encore en attente. Aucun compte de trésorerie ni journal n'est modifié.
2. **Exécution** — un utilisateur disposant de `treasury.transfer` choisit le compte payeur, la date réelle et la référence du justificatif. Le RPC vérifie le compte actif, le type de compte compatible avec le mode, le solde, la période comptable et le montant encore remboursable.
3. **Annulation / échec** — une demande en attente peut être annulée sans mouvement financier. Les motifs d'annulation et d'échec sont persistés et visibles dans l'historique ; aucun compte n'est débité. Une nouvelle tentative doit être une nouvelle demande avec une nouvelle clé d'idempotence.

## Garanties techniques

- Isolation organisationnelle renforcée par des clés étrangères composites paiement/facture + organisation.
- RLS activée ; lecture via permission de trésorerie ; écritures directes interdites aux rôles authentifiés.
- RPC idempotente à l'enregistrement et à l'exécution.
- Verrouillage du paiement et de la facture ; les demandes en attente réservent la capacité remboursable du paiement **et de la facture**, même lorsque plusieurs paiements règlent la même facture.
- Le compte de décaissement doit être actif, disposer du solde et utiliser la même devise que le paiement ; les comptes d’une autre devise sont exclus du formulaire et rejetés côté SQL.
- Le décaissement, la transaction de trésorerie, l'écriture comptable, le montant remboursé du paiement et le solde de facture sont exécutés dans la même transaction PostgreSQL.
- Les remboursements directs et ceux issus des avoirs partagent le plafond de trésorerie disponible par facture ; le tableau de bord et les rapprochements déduisent les deux catégories, selon leur date réelle de sortie.
- Le tableau de bord présente les encaissements nets ; les graphiques mensuels imputent chaque remboursement direct à sa date réelle d’exécution, sans réécrire le mois de l’encaissement initial.
- Les montants sont transmis en décimal texte avec au plus deux décimales afin d'éviter les pertes de précision JavaScript.

## Tests et validation

Le contrat SQL `supabase/tests/customer-payment-refund-workflow-contract.sql` est exécuté pendant le rejeu complet des migrations. Il vérifie notamment les privilèges, les clés tenant-scoped, l'absence de mouvement de trésorerie à la demande, les contrôles de l'exécution et les agrégats nets des remboursements.

## Limites / déploiement

- Cette PR ne déclenche aucun remboursement réel et ne modifie aucune donnée de production.
- La migration doit passer le rejeu complet et les tests de build avant fusion.
- La migration de production exige un préflight frais et une sauvegarde vérifiée et restaurable.
- Le processus métier actuel sépare l'enregistrement de la demande et son exécution par les permissions `payments.record` et `treasury.transfer`. Une validation hiérarchique distincte nécessiterait une permission d'approbation et une politique de délégation définies par l'organisation.
