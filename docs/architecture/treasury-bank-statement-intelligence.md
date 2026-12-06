# MAGNISA Bank Statement Intelligence

## Statut

Spécification d'intégration approuvée pour prolonger le rapprochement bancaire existant. Cette spécification ne signifie pas que l'OCR ou l'analyse d'images sont déjà implémentés.

## Objectif produit

Permettre à un utilisateur autorisé d'importer un relevé bancaire sous forme de CSV, XLSX, PDF texte, PDF numérisé, JPG, JPEG ou PNG. MAGNISA extrait les opérations, contrôle leur cohérence, puis les présente dans le rapprochement bancaire existant. Il ne doit exister qu'un seul registre de relevés et un seul moteur de rapprochement.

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

Magnibox pourra être une source d'entrée ultérieure : détection d'une pièce jointe dans une boîte de l'organisation, quarantaine et transfert vers le même pipeline. L'import manuel depuis Trésorerie reste le premier parcours à livrer ; l'intégration e-mail ne doit pas bloquer l'import d'images.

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

### Étape 4 — Magnibox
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
