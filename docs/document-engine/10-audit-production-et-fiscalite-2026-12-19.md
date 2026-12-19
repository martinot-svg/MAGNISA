# Audit de clôture CI, migrations et fiscalité commerciale — 19 décembre 2026

## 1. CI de la PR #620

La PR #620 est fusionnée dans `main` (merge commit `a94efca81f3ceec7a6bb57415c2301543da725cf`, head `96606eaf7d1211b5f83de8287f1446feee04c068`).

Les exécutions GitHub sur ce head sont toutes réussies :
- MAGNISA CI : build, Deno Edge Functions, sécurité trésorerie, tests responsive et MAGNIBOX E2E ;
- Supabase migration replay ;
- contrat de performance des index PostgreSQL.

Cela valide le replay sur la base de test CI, pas l'application des migrations à la base de production.

## 2. Migrations correctives et production

### Storage `public-assets`

Lecture seule sur le projet Supabase de production :
- le bucket est public, mais `file_size_limit` et `allowed_mime_types` sont encore NULL ;
- huit politiques temporaires anon sont encore présentes (quatre INSERT et quatre UPDATE), toutes ciblant les deux chemins vidéo de la landing page ;
- les versions `20261216120000` et `20261218234600` ne figurent pas dans le registre de migrations de production.

La migration `20261218234600_reconcile_public_assets_storage_security.sql` a passé le replay CI. Son contrat conserve la lecture publique, impose MP4 et 100 MiB, supprime les huit politiques nommées et vérifie l'absence de politiques d'écriture anon restantes ciblant le bucket.

Elle n'a pas été appliquée à la production dans cet audit.

### Idempotence des frais Mobile Money

Lecture seule sur la production :
- `public.lot1_financial_idempotency` existe et contient un enregistrement `customer_payment` terminé ;
- `private.customer_payment_fee_idempotency` est absente ;
- la RPC de production `record_customer_payment_with_fee_v3` est encore l'ancienne définition sans verrou idempotent complémentaire ni empreinte complète des paramètres de frais ;
- aucune ligne de paiement ne porte actuellement de frais Mobile Money non nuls et aucun mouvement de frais correspondant n'a été trouvé.

La migration `20261218234700_customer_payment_fee_idempotency_forward_repair.sql` a passé le replay CI. Elle crée le registre privé, reprend les clés de paiement historiques terminées et remplace la RPC par une version transactionnelle protégée par empreinte et verrou de ligne.

La migration n'a pas été appliquée à la production. Avant application, la revue finale doit vérifier la compatibilité de la reprise des clés historiques et les contrats comptables de frais pour chaque opérateur et chaque prise en charge.

## 3. Audit fiscal commercial

### État actuel observé

- `company_settings` possède `vat_status` et `vat_rate`, mais pas `price_entry_mode` ni un `amount_display_mode` d'organisation.
- `amountDisplayMode` est enregistré dans la configuration de chaque modèle documentaire commercial. Les valeurs actuelles sont `ht`, `ttc`, `both` et `none`.
- `QuoteBuilder` et `InvoiceBuilder` affichent actuellement le prix unitaire HT et calculent l'aperçu HT/TVA/TTC dans le navigateur.
- Les RPC `create_quote_draft` et `create_invoice_draft` recalculent correctement les totaux côté serveur, mais interprètent le prix transmis comme un prix HT. Les taux sont repris de `services.tax_rate` ou de la ligne de commande.
- `issue_invoice` revalide les quantités et comptabilise les bases taxables et la taxe, mais ne crée pas de snapshot fiscal commercial dédié.
- Les conversions devis → commande → facture copient les montants et taux de lignes existants. Il faut préserver cette continuité et ne pas réinterpréter des documents existants avec les nouveaux paramètres.

### Conséquence

La cible validée n'est pas encore implémentée. Une migration de colonnes seule ne suffira pas. Le chantier doit couvrir simultanément :
1. les paramètres uniques par organisation et leur contrôle d'accès ;
2. le choix HT/TTC dans les deux formulaires de saisie ;
3. la conversion et les arrondis dans les RPC serveur ;
4. la persistance du prix saisi, du prix HT calculé, du taux et du mode appliqué ;
5. un snapshot fiscal immuable à la confirmation/émission ;
6. les conversions devis/commande/facture ;
7. les listes, fiches, aperçus, PDF, impression, téléchargement et e-mail ;
8. la migration des anciens réglages par modèle sans écraser leur rendu historique.

Aucun taux légal n'est imposé par ce chantier. Le taux par ligne, le régime fiscal et les exonérations restent des données métier distinctes.

## 4. Parcours documentaires

Les routes commerciales PDF et e-mail utilisent maintenant `loadCommercialDocument` et `renderPdf`. La route PDF distingue impression et téléchargement, vérifie les permissions, le buffer, le MIME, la longueur et les en-têtes privés. La route e-mail vérifie les lectures, le PDF non vide et le destinataire.

Les tests d'intégration existants couvrent notamment :
- permissions export/impression ;
- isolation tenant et absence de fuite d'un document étranger ;
- erreurs de lecture ;
- MIME, Content-Length, Content-Disposition ;
- PDF avec signature et fin de fichier ;
- contrôle d'accès aux routes paie et rapport.

La couverture n'est pas encore une preuve exhaustive de tous les documents et de toutes les ressources (logos privés, modèles, longues multipages, téléchargements sur mobile, impressions navigateur et pièces jointes réellement envoyées). Les routes comptables et les autres exports doivent faire l'objet de tests ciblés avant clôture.

## 5. Correctif de livraison inclus dans cette branche

La route d'envoi commercial utilise désormais le validateur e-mail commun `isValidEmailAddress`, au lieu de conserver une deuxième expression régulière locale. Cela aligne le comportement des envois commerciaux et des bulletins de paie.

## 6. Garde-fous de clôture

- Les contrôles CI verts sur GitHub ne valent pas validation de la production.
- Aucune migration de production, fusion de cette branche ni déploiement n'est déclenché par ce document.
- La fiscalité commerciale ne peut être déclarée terminée avant les RPC, snapshots, formulaires, rendu et tests multi-organisation.
- Aucun document définitif historique ne doit être recalculé à partir de paramètres actuels.
