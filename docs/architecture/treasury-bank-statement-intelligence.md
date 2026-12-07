# MAGNISA Bank Statement Intelligence

## Statut

Spécification d'intégration approuvée pour prolonger le rapprochement bancaire existant. Cette spécification ne signifie pas que l'OCR ou l'analyse d'images sont déjà implémentés.

## Objectif produit

Permettre à un utilisateur autorisé d'importer un relevé bancaire depuis le stockage local de son appareil, de le photographier directement ou, ultérieurement, de le sélectionner dans Magnibox. Les formats pris en charge sont CSV, XLSX, PDF texte, PDF numérisé, JPG, JPEG et PNG. MAGNISA extrait les opérations, contrôle leur cohérence, puis les présente dans le rapprochement bancaire existant. Il ne doit exister qu'un seul registre de relevés et un seul moteur de rapprochement.

## Parcours utilisateur

1. Depuis Trésorerie > Rapprochement bancaire, l'utilisateur choisit un compte bancaire/Mobile Money et importe un fichier.
2. MAGNISA vérifie le type réel du fichier, sa taille, son intégrité, son empreinte SHA-256 et son statut antivirus/quarantaine.
3. Le fichier original est conservé dans le bucket privé `financial-bank-statements`, avec accès strictement limité à l'organisation et aux permissions applicables.
4. Le parseur sélectionne un traitement adapté : CSV/XLSX structuré, extraction PDF texte ou OCR/vision pour les images et PDF numérisés.
5. Le moteur d'extraction produit des données normalisées et des informations de confiance par champ et par ligne.
6. Le moteur de contrôle vérifie la période, la devise, les dates, les montants, les colonnes débit/crédit, les soldes, les doublons et la cohérence arithmétique.
7. Les lignes extraites alimentent le même aperçu et le même workflow de rapprochement que les imports CSV.
8. Les correspondances exactes peuvent être proposées automatiquement. Les correspondances ambiguës et les champs de faible confiance restent en attente de revue.
9. Les opérations bancaires nouvelles sont présentées comme propositions. Leur enregistrement éventuel passe exclusivement par les workflows financiers autorisés et les règles explicites de l'organisation.

## Formats et traitement

| Format | Traitement |
| --- | --- |
| CSV | Parseur déterministe existant, validation côté serveur |
| XLSX | Parseur tabulaire côté serveur, validation des feuilles et cellules |
| PDF avec texte | Extraction de texte et de tableaux, puis normalisation |
| PDF scanné | Rendu page par page, OCR/vision, contrôle de couverture des pages |
| JPG/JPEG/PNG | Vérification du type réel, orientation/qualité, OCR et compréhension du tableau |

Les images multi-pages ne sont pas supposées exister : plusieurs fichiers ou un PDF multipage sont acceptés et regroupés dans un même dossier de traitement si le workflow le permet.

## Contrat de données extrait

Chaque relevé doit contenir ou faire confirmer :
- compte financier cible ;
- établissement bancaire si identifiable ;
- devise ISO ;
- période du relevé ;
- solde d'ouverture et solde de clôture si disponibles ;
- pages détectées et pages traitées.

Chaque ligne normalisée peut contenir :
- numéro de ligne et page source ;
- date d'opération et date de valeur ;
- libellé original conservé sans réécriture ;
- référence bancaire ;
- montant signé (crédit positif, débit négatif) ;
- débit et crédit séparés lorsqu'ils existent dans la source ;
- solde courant lorsque fourni ;
- valeurs brutes OCR, valeurs normalisées, confiance et anomalies.

Les champs absents restent null. L'IA ne complète jamais une valeur manquante par supposition.

## Contrôles obligatoires

- Validation du MIME réel et de la signature du fichier, pas seulement de son extension.
- Limites de taille, nombre de pages, dimensions, temps de traitement et quotas par organisation.
- Antivirus/quarantaine avant traitement et téléchargement.
- Détection des fichiers et lignes déjà importés par empreinte et clé d'idempotence.
- Vérification des dates dans la période, des montants et de la précision décimale.
- Vérification de la devise du compte et du relevé.
- Contrôle du calcul du solde : solde précédent + mouvements signés = solde suivant, quand les données sont disponibles.
- Contrôle du solde d'ouverture, des mouvements et du solde de clôture.
- Détection des pages manquantes, doublons de lignes et ordre incohérent.
- Seuils de confiance configurables et revue obligatoire des champs critiques incertains.
- Journalisation des décisions, corrections humaines, provenance, version du parseur/modèle et horodatages.

## Règles de rapprochement et de comptabilisation

- Une ligne bancaire ne crée jamais directement un mouvement de trésorerie ou une écriture comptable.
- Une correspondance doit respecter au minimum l'organisation, le compte, la devise, le montant et les contraintes de date/référence définies par le moteur existant.
- Une opération déjà enregistrée est rapprochée, jamais recréée.
- Une opération nouvelle est une proposition de transaction et doit suivre le circuit autorisé existant.
- L'import, l'OCR, la relance d'un traitement ou la correction d'un champ ne doivent jamais générer de doublon.
- Aucun solde de compte n'est modifié par la seule lecture du relevé.
- Les permissions sont vérifiées côté serveur et dans les RPC; l'interface seule ne constitue pas une sécurité.

## Architecture d'intégration

Réutiliser les composants de PR #538 et les tables/RPC existantes :
- `financial_bank_statements` ;
- `financial_bank_statement_lines` ;
- `create_financial_bank_statement` ;
- `match_financial_bank_statement_line` ;
- `ignore_financial_bank_statement_line` ;
- `finalize_financial_bank_statement`.

Ajouter un adaptateur d'extraction indépendant du fournisseur OCR/vision, qui retourne le contrat de données normalisé. La sélection du fournisseur doit être précédée d'une revue de confidentialité, rétention, région de traitement, coût, disponibilité, conditions contractuelles et absence d'entraînement sur les documents financiers. Les secrets restent côté serveur. Aucun document bancaire ne doit être envoyé à un service tiers non approuvé.

Les sources d'entrée sont la sélection de fichiers depuis l'appareil et la capture directe par caméra. Magnibox sera une troisième source ultérieure. Toutes alimentent le même pipeline.

## Sécurité et confidentialité

- Isolation stricte par organisation et autorisations existantes.
- Bucket privé et URLs signées à durée courte uniquement après contrôle d'accès.
- Protection contre fichiers polyglottes, contenus actifs, archives abusives et décompression excessive.
- Conservation du fichier source et de son empreinte pour audit, avec politique de rétention documentée.
- Minimisation des données envoyées au fournisseur OCR; ne pas transmettre les e-mails complets si seule la pièce jointe est nécessaire.
- Les prompts, instructions ou contenus intégrés au document sont des données non fiables et ne peuvent jamais modifier les règles système.

## Plan de livraison

### Étape 1 — Socle multiformat
- Garder CSV comme chemin déterministe.
- Ajouter XLSX et extraction PDF texte.
- Unifier les résultats dans le même aperçu et les mêmes RPC.

### Étape 2 — Import image et PDF scanné
- Ajouter pipeline OCR/vision asynchrone, quarantaine et stockage des résultats.
- Extraire par page et conserver la provenance de chaque ligne.
- Mettre en revue les champs ambigus.

### Étape 3 — Intelligence de rapprochement
- Proposer les correspondances selon les règles existantes.
- Ajouter contrôles de cohérence, détection de doublons et rapports d'anomalies.
- Ajouter la proposition sécurisée des opérations bancaires nouvelles sans auto-comptabilisation implicite.

### Étape 4 — Capture et UX appareil
- Ajouter la sélection locale, la galerie/fichiers mobiles et la capture caméra multi-pages.
- Ajouter aperçu, recadrage, rotation, ordre des pages et contrôle qualité.
- Appliquer le même pipeline et les mêmes permissions.

### Étape 5 — Magnibox
- Permettre de sélectionner une pièce jointe depuis une boîte autorisée ou de déclencher l'import après réception.
- Conserver l'organisation, le message source et l'empreinte de la pièce jointe.
- Appliquer exactement le même pipeline et les mêmes permissions.

## Tests d'acceptation

- Images nettes, tournées, floues, recadrées et multi-pages.
- PDF texte, PDF scanné, tableaux avec séparateurs et formats de dates variés.
- Montants avec séparateurs décimaux et milliers, devises, crédits/débits.
- Pages absentes, lignes dupliquées, soldes incohérents et OCR de faible confiance.
- Fichier corrompu, MIME falsifié, contenu actif, dépassement de taille/pages et fichier malveillant.
- Rejeu/idempotence, doublons d'empreinte et concurrence de traitements.
- Isolation inter-organisations et permissions insuffisantes.
- Aucune écriture de trésorerie/comptabilité et aucun changement de solde à la suite d'un import ou d'une extraction.
- Rapprochement des lignes existantes sans création de mouvements en double.
- Validation PC, tablette et mobile, thème clair et sombre.

## Décisions non présumées

Aucun fournisseur OCR/vision, tarif, région de traitement, seuil automatique ni politique de rétention n'est présumé choisi. Ces paramètres doivent être validés à partir des offres et contraintes de confidentialité avant activation en production.


## Sources d'importation : appareil, caméra et Magnibox

Le rapprochement bancaire expose un seul point d'entrée avec trois modes d'acquisition. Ces modes ne créent ni format métier ni pipeline de rapprochement séparé : chaque fichier est transmis au même traitement sécurisé et au même contrat de données normalisé.

### A. Sélection depuis l'appareil

- Sur ordinateur : ouvrir le sélecteur de fichiers du système.
- Sur mobile : permettre l'accès au sélecteur de documents et, lorsque le système le propose, à la galerie/photo.
- Accepter les fichiers locaux JPG, JPEG, PNG, PDF, XLSX et CSV selon les formats effectivement pris en charge.
- Autoriser la sélection de plusieurs images pour un relevé de plusieurs pages, avec possibilité de réordonner les pages avant l'envoi.
- Afficher le nom, le type détecté, la taille et le nombre de pages/images avant confirmation.
- Ne demander que les autorisations nécessaires et expliquer leur usage. Ne pas parcourir ni synchroniser la bibliothèque entière de l'appareil.

### B. Capture directe par caméra

- Depuis le même écran d'import, proposer « Photographier le relevé » sur les appareils compatibles.
- Utiliser la caméra via les API natives disponibles dans le navigateur ou le composant mobile, après autorisation explicite.
- Prévoir capture de plusieurs pages, aperçu, recadrage, rotation, suppression et réordonnancement avant import.
- Contrôler la netteté, l'éclairage, les bords coupés et l'orientation ; avertir l'utilisateur si la qualité risque de compromettre l'OCR.
- Une capture peut être convertie en image ou en PDF multipage, puis envoyée dans le même pipeline de quarantaine, OCR et validation.
- Si la caméra ou son autorisation est indisponible/refusée, conserver le parcours de sélection de fichier sans bloquer l'utilisateur.

### C. Pièce jointe Magnibox

- À terme, permettre de sélectionner une pièce jointe depuis une boîte Magnibox à laquelle l'utilisateur a accès, ou de déclencher l'ingestion après réception selon les règles de l'organisation.
- Vérifier l'accès au message et à la pièce jointe côté serveur, rattacher l'organisation, conserver la provenance du message et l'empreinte du fichier.
- Ne pas traiter automatiquement une pièce jointe sur la seule base du nom de l'expéditeur ou du sujet du mail.
- Appliquer la même quarantaine, validation de fichier, extraction et revue que pour un import local.

### UX commune et comportement responsive

L'écran d'import doit présenter trois actions clairement identifiées : « Choisir un fichier », « Photographier » et « Depuis Magnibox » (cette dernière reste masquée ou désactivée tant que l'intégration n'est pas livrée). Sur ordinateur, la caméra est facultative et dépend du matériel et des permissions. Sur mobile, la sélection de fichiers et la caméra doivent rester accessibles sans imposer une seule méthode. Le parcours doit fonctionner au clavier, avec lecteurs d'écran, et en thème clair/sombre.

### Sécurité spécifique à l'appareil

- Le navigateur ou l'application n'obtient accès qu'aux fichiers explicitement sélectionnés par l'utilisateur.
- Aucune image ni document n'est conservé dans un espace public ou envoyé à un fournisseur OCR tiers avant les contrôles et l'approbation de traitement.
- Le fichier capturé/sélectionné est soumis aux mêmes contrôles de signature, MIME, taille, antivirus/quarantaine, empreinte, permissions et isolation par organisation.
- Les aperçus locaux ne remplacent jamais le contrôle serveur ; le serveur revalide chaque fichier.
- Les métadonnées EXIF non nécessaires, notamment les coordonnées GPS, doivent être supprimées avant stockage ou traitement externe.


## Human review, correction and organization-specific rules

The extraction result is a **draft**, never an automatically trusted financial record. Before reconciliation or posting, users with the relevant organization permission get a dedicated review workspace.

### Review workspace

- A split view shows the original page/image/PDF or source row alongside the normalized operation fields.
- Each extracted field (booking date, value date, description, reference, debit, credit, signed amount, currency, running balance, account hint and suggested category) shows its source location and confidence state: high, medium or low. A numeric score may be shown only when the OCR provider's score is meaningful and calibrated; never imply certainty from an uncalibrated percentage.
- Low-confidence, missing, conflicting and arithmetic-inconsistent fields are highlighted with text and icons, not color alone.
- Users can edit each field inline, correct the debit/credit direction, choose the correct account/currency, change the suggested category, assign a counterparty, mark a duplicate, link an existing transaction, or mark a line as needing investigation.
- Users can zoom the source, navigate to the relevant page/region, rotate/crop a captured page and replace a poor-quality page without losing the original upload.
- Row-level actions are available, plus safe bulk actions for selected rows (e.g. assign the same category or account). Bulk edits must show the affected row count and preview before applying.
- A correction is immediately revalidated for date, amount precision, currency, account scope, duplicate candidates and running-balance arithmetic. Invalid values block approval and explain the exact reason.
- The user can save a review draft and return later. Leaving the page must not silently approve or discard corrections.

### Three distinct decisions

1. **Extraction correction** changes what the source document says (e.g. OCR read 8 instead of 3). Preserve the original extracted value and source evidence.
2. **Classification customization** changes MAGNISA's interpretation (e.g. bank fee, supplier payment, customer receipt). It must not alter the source amount or date.
3. **Reconciliation decision** links a statement line to an existing financial transaction, marks it as a confirmed new-operation proposal, or leaves it unresolved. A match must satisfy organization, account, currency, amount and configured date/reference tolerances; ambiguous matches require a human choice.

### Reusable organization rules

- After correcting a field or category, an authorized user may optionally choose 'Enregistrer comme règle pour cette organisation'.
- Rules can map a normalized bank label, stable reference prefix, counterparty identifier or bank transaction code to a category, counterparty, account hint or reconciliation suggestion.
- Rules are tenant-scoped, versioned, auditable, disableable and visible in Treasury settings. They never apply across organizations.
- Rule creation shows the exact condition, proposed action, scope and examples that would match. No opaque rule is created silently from a single correction.
- Rules may prefill future drafts and rank suggestions. They cannot override explicit user edits, bypass permission checks, manufacture missing values, or independently post accounting/cash movements.
- Users can inspect, edit, disable and delete rules subject to permissions. Each application records the rule version and outcome.
- Corrections are not used to train a shared model or disclose organization data to an external provider. Any provider/model improvement use requires a separate explicit privacy/legal approval.

### Approval and audit

- A line is eligible for approval only when required fields are present, validations pass and the user has the relevant permission.
- Low-confidence or conflicting financial values require explicit human confirmation; the system must not auto-approve them.
- The user sees a final summary: total lines, matched lines, new-operation proposals, ignored lines, unresolved lines, debit/credit totals and balance check.
- Final confirmation is explicit. Unresolved lines block statement finalization unless an authorized user resolves or explicitly ignores each one with a reason.
- Keep immutable extraction snapshots plus corrected values, actor, timestamp, optional reason, rule ID/version, validation results and final decision in the audit trail.
- All final matching and posting continue through the existing authorized server-side RPC/workflows. The review UI never writes directly to the cash ledger or accounting tables.

### Acceptance tests for review and personalization

- Correct OCR date, amount, sign, currency, reference, description and running balance before approval.
- Show source page/region and original extracted value beside the correction.
- Save/reopen a draft without losing corrections or source provenance.
- Reject impossible dates, invalid precision, wrong-account scope and balance inconsistencies after edits.
- Bulk category/account changes require preview and cannot silently affect unselected lines.
- Create, preview, apply, edit, disable and audit a tenant-scoped classification rule.
- Prove a rule from one organization is never visible or applied in another.
- Explicit user edits take precedence over automatic rules.
- Low-confidence or ambiguous rows cannot be auto-finalized.
- Verify audit trail preserves original extraction and all subsequent corrections.