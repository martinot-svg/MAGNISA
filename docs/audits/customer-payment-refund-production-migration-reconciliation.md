# MAGNISA — Reconciliation read-only des six migrations Paiements / Remboursements

Date du relevé : 2027-01-02 (UTC)
Projet Supabase : `pmlzirobpdlzsrvtkvir`
Référence : `main` au commit `35cf221d1133a6b50d30cc437faacf03f8b44287`

## Décision

**Aucune des six migrations ci-dessous n'est déclarée appliquée ni autorisée à être appliquée en production par ce relevé.** Le relevé sert à documenter les dépendances et l'état réel observé en lecture seule. Les tests de replay local ne constituent pas une autorisation de déploiement.

## État distant observé en lecture seule

- Dernière version du registre Supabase : `20261224101022` (`update_customer_payment_receipt_identity`).
- Les six versions ci-dessous sont absentes de `supabase_migrations.schema_migrations`.
- La migration de fondation `20261225080000` est également absente du registre.
- `public.customer_payment_refunds` n'existe pas encore.
- `public.payments.refunded_amount` n'existe pas encore.
- `public.customer_payment_receipt_versions` n'existe pas encore.
- `public.customer_payment_refund_evidence_versions` n'existe pas encore.
- Le bucket privé `customer-payment-documents` n'existe pas encore.
- Les prérequis déjà utilisés par la fondation — tables `payments`, `invoices`, `organizations`, `financial_accounts`, `journal_entries`, `accounting_posting_rules`, `credit_notes`, `credit_note_refunds` — existent.
- Les fonctions de contrôle d'organisation, de période comptable, de résolution PCG, de journalisation comptable et d'audit appelées par la fondation existent.

Ce constat explique pourquoi les objets du nouveau module ne sont pas encore visibles en production : la fondation elle-même n'a pas encore été appliquée. Il ne prouve pas, à lui seul, que l'ensemble du lot est prêt à être déployé.

## Revue individuelle

| Version | Migration | Dépendances et contrôle requis |
|---|---|---|
| `20261230120000` | `customer_payment_refund_safe_history_rpc` | Dépend de `public.customer_payment_refunds`, créée par la fondation `20261225080000`. Vérifier la portée tenant, les permissions `treasury.view` / `payments.record` et l'absence d'accès direct non autorisé. |
| `20261231110000` | `customer_payment_document_archive_tenant_keys` | Ajoute les clés uniques composites `(id, organization_id)` sur reçus et remboursements. La table des remboursements doit exister avant cette migration. |
| `20261231120000` | `customer_payment_document_versions_private_archive` | Crée le bucket privé, les deux tables de versions immuables, les politiques RLS et les RPC d'enregistrement. Dépend des tables reçus/remboursements et des clés composites précédentes. |
| `20261231130000` | `require_archived_evidence_for_refund_execution` | Installe le trigger de garde sur `customer_payment_refunds`. La version initiale ne vérifiait que la ligne de métadonnées ; la correction complémentaire PR #688 renforce le contrôle avec l'existence de l'objet dans `storage.objects`. |
| `20261231160000` | `harden_refund_evidence_concurrency_and_actor` | Remplace la RPC de preuve de remboursement : clé d'objet unique, verrouillage de la demande, attribution séquentielle de version et acteur explicite. Dépend de la table de preuves créée par la migration précédente. |
| `20261231170000` | `harden_receipt_archive_concurrency` | Remplace la RPC d'archivage des reçus : clé d'objet unique, verrouillage du reçu et version séquentielle. Dépend de la table des versions de reçus. |

## Ordre de dépendance du lot

1. `20261225080000_customer_payment_refund_workflow.sql` — fondation du workflow et création de `customer_payment_refunds`.
2. `20261230120000_customer_payment_refund_safe_history_rpc.sql`.
3. `20261231110000_customer_payment_document_archive_tenant_keys.sql`.
4. `20261231120000_customer_payment_document_versions_private_archive.sql`.
5. `20261231130000_require_archived_evidence_for_refund_execution.sql`.
6. `20261231160000_harden_refund_evidence_concurrency_and_actor.sql`.
7. `20261231170000_harden_receipt_archive_concurrency.sql`.
8. Correction complémentaire PR #688 : garde exigeant l'objet physique dans le bucket privé.

L'ordre ci-dessus décrit les dépendances SQL ; il ne constitue pas une approbation de mise en production.

## Conditions restant à satisfaire avant toute autorisation distincte

- Rejouer le lot complet dans une base isolée à partir de l'état de schéma correspondant à la production, pas seulement depuis une base vide.
- Vérifier les contraintes et index déjà présents, les signatures RPC, les politiques RLS et les grants réellement actifs sur le projet distant.
- Vérifier les migrations de fondation et de reçus déjà allowlistées dans le même lot, leurs checksums et leur ordre exact.
- Réaliser sauvegarde et restauration vérifiées sur le commit candidat.
- Exécuter le préflight distant en lecture seule et conserver ses sorties.
- Faire une revue finale de sécurité et comptabilité, puis obtenir une autorisation explicite distincte avant toute application en production.

## Garde-fous

- Ne pas ajouter ces six versions à l'allowlist sur la seule base du replay local.
- Ne pas marquer manuellement une version comme appliquée.
- Ne pas utiliser `supabase db push --include-all`.
- Ne pas modifier directement le registre de migrations.
- Ne pas appliquer de SQL sur la base de production dans le cadre de cette réconciliation.


## Contrôles complémentaires sur la production (lecture seule)

Snapshot exécuté directement sur le projet distant après la première revue :

- Registre : 317 lignes ; dernière version 20261224101022.
- public.customer_payment_receipts existe.
- public.customer_payment_refunds, les tables de versions et le bucket privé sont absents, conformément à l'absence de la fondation et de l'archive.
- La contrainte financial_transactions_kind_check autorise déjà le type customer_refund.
- La règle comptable customer_refund / settlement / customer_receivable / 411 n'est pas encore présente ; elle est créée par la migration de fondation 20261225080000. Elle ne doit donc pas être considérée comme un prérequis déjà satisfait.
- Aucun doublon de paire (id, organization_id) n'a été observé sur les paiements et factures ; la table des reçus existe.
- Les migrations de fondation 20261225080000, de limitation de vérification publique 20261225100000 et de garde d'éligibilité des reçus 20261225110000 figurent déjà dans l'allowlist, mais aucune n'est enregistrée dans le registre distant. Le lot de release réel doit donc être lu comme un ensemble ordonné, pas comme six migrations indépendantes pouvant être exécutées isolément.

## Analyse de risque par migration

1. **20261230120000 — historique des remboursements.** La politique de lecture directe reste réservée à treasury.view. La RPC de lecture vérifie l'accès à l'organisation et accepte treasury.view ou payments.record, mais ne retourne ni référence de preuve, ni motif d'échec, ni données d'annulation. Dépendance bloquante : table de remboursement de la fondation.
2. **20261231110000 — clés tenant composites.** Deux index uniques sont ajoutés en IF NOT EXISTS. Le contrôle distant ne relève pas de doublon de paire sur les paiements/factures ; la table des reçus existe. L'index de remboursement dépend de la table créée par la fondation.
3. **20261231120000 — archive privée.** Le bucket est explicitement privé, limité à 10 MiB et aux PDF/JPEG/PNG. Les tables activent RLS ; les utilisateurs authentifiés ont uniquement SELECT via permission treasury.view ; le rôle de service ne peut qu'ajouter des versions, pas les modifier/supprimer. Les politiques Storage ne permettent pas d'upload direct authentifié. Les deux tables parentes doivent exister avant l'installation des FK.
4. **20261231130000 — garde d'exécution.** Le trigger bloque la transition vers executed sans ligne de preuve. Pris seul, le contrôle initial ne prouve pas que l'objet existe physiquement ; c'est précisément le défaut corrigé par la migration additive de la PR #688. Cette migration initiale ne doit pas être considérée comme suffisante sans cette correction.
5. **20261231160000 — concurrence et acteur des preuves.** La RPC exige le rôle service_role, un acteur explicite, un chemin d'upload unique, verrouille la demande de remboursement et attribue la version après verrouillage. L'ancienne signature est supprimée et la nouvelle signature est réservée au rôle serveur.
6. **20261231170000 — concurrence des reçus.** La RPC verrouille le reçu parent avant de calculer la prochaine version, exige un chemin d'upload unique et limite l'enregistrement au rôle serveur. created_by est fourni par l'appelant serveur et reste optionnel côté SQL pour compatibilité.

## Résultat des validations applicatives

Sur la branche de la PR #688, les validations observées sont toutes terminées avec succès :

- MAGNISA CI : 5 jobs réussis.
- Rejeu complet des migrations Supabase et contrats SQL : réussi.
- Contrat de performance/index PostgreSQL : réussi.

Ces résultats valident le code et le rejeu local isolé. Ils ne remplacent pas le contrôle du schéma distant, la sauvegarde/restauration du commit de release ni l'autorisation explicite d'application.

## Décision de réconciliation

Le registre distant confirme que ces migrations sont réellement en attente, et non des migrations déjà appliquées dont le nom ou le checksum serait simplement différent. Il n'existe donc aucune preuve permettant de les inscrire dans le manifeste production-history-reconciliation.tsv comme renamed, recovered ou absorbed.

Elles sont des migrations locales en avance sur la tête distante. La fondation et les migrations de reçu déjà allowlistées doivent être livrées avant leurs dépendances. Le présent audit n'ajoute pas les six versions à l'allowlist et ne modifie pas le registre distant. Une autorisation de release doit porter sur le lot ordonné complet, avec sauvegarde/restauration et préflight exacts, et non sur un test local pris isolément.
