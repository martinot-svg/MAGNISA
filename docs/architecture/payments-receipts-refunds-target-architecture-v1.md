# MAGNISA — Contrat d'architecture cible Paiements / Reçus / Remboursements
**Version :** 1.0 — 24 décembre 2026  
**Dépendance :** `magnisa-payments-receipts-refunds-audit-2026-12-24.md`

## A. Invariants métier
- Le paiement est l'événement financier. Le reçu est une représentation documentaire immuable de ce paiement à sa date d'émission.
- Un paiement confirmé possède au plus un reçu officiel REC; un nouvel aperçu, téléchargement ou partage ne crée jamais de paiement ni de reçu.
- Une correction autorisée crée une nouvelle version documentaire liée au même reçu et conserve les versions antérieures. Elle ne change ni l'identifiant ni le numéro REC.
- L'annulation d'un paiement est une opération métier explicite, motivée et auditée; elle ne supprime ni paiement ni reçu.
- Un remboursement est un flux distinct. Le mouvement de trésorerie et l'écriture de remboursement sont postés seulement après confirmation de l'exécution réelle.
- Les données inter-organisations ne sont jamais accessibles via un identifiant fourni par le client sans contrôle organisationnel et permission côté serveur.

## B. Modèle de données cible (additif)
### `customer_payment_receipts`
Ajouter le snapshot d'émission et le pointeur de version courante, sans écraser les numéros existants :
- `remaining_balance_at_issue numeric(18,2) not null`
- `document_language text not null default 'fr'` avec contrainte `fr|en`
- `issued_snapshot jsonb not null` (identité société, libellés, devise, montant, solde, mode, référence facture et date)
- `current_version integer not null default 1`
- `verification_token_hash text unique` (seul le hash est conservé)
### `customer_payment_receipt_versions`
- identifiant, organisation, reçu, version, date, acteur, motif, hash SHA-256, chemin privé PDF, snapshot JSON, version courante.
- Unicité (organisation, reçu, version); suppression interdite aux rôles applicatifs.
### `customer_payment_cancellations`
- organisation, payment_id unique, raison obligatoire, date, auteur, type d'annulation, request_key idempotente, référence à l'écriture de contrepassation.
- Ne pas ajouter simplement un statut « cancelled » sans journal d'audit et correction cohérente de la facture, du compte, des transactions et du journal.
### `customer_payment_refunds`
- organisation, payment_id, invoice_id, amount, currency, refund_method, refund_reference, reason, requested_at/by, status métier, execution_status technique, executed_at/by, financial_account_id, request_key, proof reference, journal_entry_id.
- Statuts métier : `registered`, `partially_refunded`, `refunded`, `cancelled`.
- États techniques : `pending`, `executed`, `failed`.
- Contraintes : montant positif, total exécuté ≤ montant remboursable, unicité de request_key par organisation.
- Séparer l'enregistrement de la demande et l'exécution : la première ne modifie pas le solde de trésorerie.
### Justificatifs
- Bucket privé `customer-payment-evidence`; table de métadonnées versionnée, organisation, paiement, type, nom original, MIME détecté, taille, checksum, chemin privé, acteur, horodatage, statut de contrôle.
- Autoriser PDF/JPG/JPEG/PNG seulement; vérifier signature réelle du fichier côté serveur; quotas et tailles plafonnées; liens signés à durée courte.

## C. RPC transactionnelles
### Enregistrement
Conserver le flux actuel `record_customer_payment_with_receipt_v1` après tests de compatibilité. Le snapshot doit être créé dans la même transaction que le paiement et le reçu. Idempotence stricte : même clé + même payload retourne la même opération; même clé + payload différent échoue.

### Annulation
Nouvelle RPC `cancel_customer_payment_v1` :
1. authentifier et vérifier l'organisation, la permission et la fenêtre autorisée;
2. verrouiller le paiement, la facture, le compte et le reçu;
3. exiger un motif non vide et une clé idempotente;
4. refuser double annulation, paiement déjà remboursé ou période comptable fermée;
5. poster la contrepassation et mettre à jour le solde de facture/compte de façon équilibrée;
6. conserver le reçu, ajouter son statut documentaire « annulé » et une date de validité;
7. écrire l'audit event et retourner le résultat existant lors d'une répétition idempotente.

### Remboursement
- `register_customer_payment_refund_v1` : vérifie le montant disponible, la permission, la clé idempotente et enregistre une demande; aucun mouvement trésorerie.
- `execute_customer_payment_refund_v1` : verrouille demande et compte; vérifie la preuve et le solde, poste une seule transaction financière et une écriture équilibrée; passe l'état technique à `executed`; les répétitions sont idempotentes.
- `fail_customer_payment_refund_v1` : consigne l'échec et sa raison sans mouvement financier.
- Le remboursement d'avoir `record_customer_credit_note_refund` reste un flux distinct. Réexaminer son statut terminal qui utilise actuellement `applied` après remboursement complet.

## D. Vérification QR publique
- Le QR encode une URL de vérification avec jeton aléatoire d'au moins 256 bits; seule l'empreinte est stockée.
- Réponse publique limitée à : numéro, émetteur, date, montant, devise, état valide/annulé et date d'annulation.
- Ne jamais renvoyer nom du client, nom du remettant, CIN, adresse, référence bancaire, facture ni identifiants internes.
- Réponses uniformes pour token inconnu/révoqué; limitation de débit; cache `no-store`; aucune clé service dans le client.

## E. PDF cible
- 100 × 60 mm paysage; marges exactes 3 mm.
- Deux colonnes : identité société (logo à côté du nom) et bloc reçu (titre + numéro sur une ligne, remettant, CIN seulement si renseignée, date DD/MM/YYYY).
- Corps : client/payeur, facture, mode de paiement, montant en lettres seulement; statut partiel/intégral; solde restant uniquement si positif.
- Signature à droite; QR en bas à droite près de la signature; slogan d'entreprise uniquement s'il est renseigné.
- Palette depuis le thème société, texte foncé, fond blanc, sans bordure extérieure.
- Langue FR/EN contrôlée par un paramètre de société; aucune traduction à partir d'une supposition.
- MGA : montant en ariary sans conversion; autres devises dans leur propre unité.
- Modes haute qualité et thermique dérivés du même snapshot; mêmes données et numéro.
- PDF archivé privé avec checksum; réimpression = même version, correction = nouvelle version.

## F. Tests d'acceptation obligatoires
1. Paiement intégral, partiel et paiements multiples sur une facture; blocage du dépassement et du solde nul.
2. Concurrence de deux paiements et de deux remboursements : aucun dépassement de solde ni double écriture.
3. Répétition idempotente identique et conflit de clé avec payload différent.
4. Annulation motivée, répétition, période fermée, fenêtre expirée, permission refusée; facture et trésorerie rapprochées.
5. Remboursement enregistré : aucun débit trésorerie; exécuté : un seul débit et une seule écriture; échec : aucun débit.
6. Remboursement partiel : montant conservé explicitement suivi; total remboursé plafonné.
7. QR : jeton valide, invalide, expiré/révoqué, reçu annulé; données publiques strictement minimales.
8. Reçu : dimensions, marges, ordre des éléments, montant lettres seul, FR/EN, CIN absente/présente, slogan vide/renseigné, solde partiel/intégral.
9. Version historique : changement de logo/couleur après émission ne modifie pas le PDF déjà émis.
10. Sécurité multi-tenant, RLS, permissions serveur, pièces jointes malformées, fichiers trop grands et accès aux versions.
11. Test visuel PDF et impression réelle à l'échelle 100 × 60 mm; contrôle thermique.
12. Migration replay, sauvegarde/restauration, réconciliation avant/après et tests de non-régression.

## G. Séquence de livraison
1. Résoudre et valider l'écart de schéma `remaining_balance_at_issue` déjà présent dans les routes mais absent de la base interrogée.
2. Ajouter tests contractuels de snapshot et de versions; migration additive et replay CI.
3. Refondre le PDF et tests de rendu; QR seulement lorsque la vérification publique est opérationnelle.
4. Construire annulation de paiement puis remboursement différé avec rapprochement comptable.
5. Ajouter justificatifs, emails, archive, recherche et permissions.
6. Préflight, sauvegarde restaurable, approbation, migration production, smoke tests, rapport de déploiement.

**Interdiction de livraison :** ne pas publier le QR tant que la route de vérification ne limite pas les données; ne pas débiter la trésorerie au stade d'enregistrement du remboursement; ne pas appliquer une migration de production avant validation des sauvegardes et du replay.
