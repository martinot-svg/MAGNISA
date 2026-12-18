# Audit des moteurs PDF, aperçus, téléchargements et envois

**Date :** 18 décembre 2026  
**Branche examinée :** `docs/document-engine-audit-architecture-20261218`  
**Méthode :** lecture des routes API, loaders, moteurs React PDF, résolveur de logos et tests existants. Aucun document réel n'a été généré à partir des données d'un client et aucun e-mail n'a été envoyé.

## 1. Architecture observée

| Domaine | Route | Moteur / loader |
|---|---|---|
| Factures et devis | `GET /api/documents/[type]/[id]/pdf` | `renderPdf` → `src/lib/pdf/document.tsx` |
| Factures et devis par e-mail | `POST /api/documents/[type]/[id]/email` | Reconstruction indépendante des données puis `renderPdf` |
| Bulletins de paie | `GET /api/payroll/payslips/[id]/pdf` | `loadPayslip` + `renderPayslipPdf` |
| Bulletins par e-mail | `POST /api/payroll/payslips/[id]/email` | Même loader et même moteur PDF |
| Rapport de gestion | `GET /api/reports/summary/pdf` | RPC `dashboard_metrics` + `Report` |
| États financiers | `GET /api/accounting/fiscal-years/[id]/statements/pdf` | `loadFiscalStatements` + moteur spécialisé |
| Aperçu de style | `POST /api/documents/style-preview` | route dédiée, à conserver isolée des documents officiels |

Le rendu commun des factures/devis est déjà partagé entre aperçu/téléchargement et pièce jointe e-mail, mais le chargement et la normalisation des données sont dupliqués entre les deux routes. Les bulletins disposent d'un loader partagé. Les états comptables restent spécialisés, ce qui est cohérent avec leur logique métier et leurs contrôles PCG.

## 2. Écarts confirmés

### 2.1 Factures/devis — bonne base, mais contrat de réponse à verrouiller

La route PDF :
- vérifie type, organisation et permissions export/impression ;
- filtre le document et ses lignes par `organization_id` ;
- récupère organisation, paramètres, modèle et snapshot ;
- vérifie les erreurs de toutes les requêtes avant rendu ;
- renvoie un PDF avec MIME, Content-Length, nom de fichier nettoyé, `private, no-store` et `nosniff` ;
- capture les erreurs de rendu.

Points à compléter :
- le chargement de logo signé est hors du `try/catch` du rendu ; une erreur du résolveur peut provoquer une réponse serveur non normalisée ;
- la présence d'un snapshot d'apparence pour un document finalisé n'est pas obligatoire dans la route : si le snapshot manque, elle utilise les paramètres actuels. Cela peut changer l'apparence historique d'un document émis. Il faut décider si le snapshot manquant doit déclencher un fallback historique contrôlé ou un blocage explicite ;
- la route e-mail duplique la collecte/normalisation des données et ne vérifie pas les erreurs des requêtes secondaires (lignes, organisation, paramètres, modèle, snapshot). Elle peut donc envoyer un PDF incomplet ou incohérent après une erreur partielle ;
- le nom de pièce jointe e-mail utilise directement la référence du document ; appliquer la même normalisation que la route PDF.

### 2.2 Bulletins de paie — loader partagé, contrôles incomplets

`loadPayslip` vérifie l'erreur de la requête bulletin et celle des règles SMIE, mais ignore les erreurs éventuelles sur :
- organisation ;
- paramètres entreprise ;
- modèle de bulletin ;
- snapshot d'apparence.

Pour un bulletin finalisé, l'absence de snapshot provoque un repli vers les paramètres actuels, ce qui peut modifier le rendu historique. Définir un comportement explicite et auditable. Lors du contrôle des données de production, un seul document finalisé est actuellement présent dans les factures, et il possède son snapshot ; aucun devis ni bulletin finalisé n'a été observé. L'absence de snapshot n'est donc pas une anomalie de donnée avérée à cet instant, mais reste un cas de robustesse à tester pour prévenir toute régression future.

La route PDF :
- contrôle la permission d'export ;
- utilise `private, no-store` et `nosniff` ;
- ne renseigne pas `Content-Length` ;
- construit le `Content-Disposition` à partir de la référence sans nettoyage explicite ;
- capture les erreurs générales, mais le statut 500 ne distingue pas les erreurs de chargement, de logo et de rendu.

La route e-mail réutilise bien `loadPayslip` et `renderPayslipPdf`, mais son nom de pièce jointe utilise également la référence calculée sans fonction commune de nettoyage.

### 2.3 Rapport de gestion — défaut le plus net

La route `/api/reports/summary/pdf` :
- ne contrôle pas explicitement les erreurs de la RPC `dashboard_metrics` ;
- ne contrôle pas explicitement les erreurs de chargement organisation, paramètres et modèle ;
- utilise `m || {}` et peut donc rendre un rapport vide après un échec de RPC ;
- ne place pas le chargement du logo et le rendu dans une gestion d'erreur dédiée ;
- renvoie seulement `Content-Type` et `Content-Disposition`, sans `Content-Length`, `Cache-Control: private, no-store` ni `X-Content-Type-Options: nosniff`.

Une erreur de données ne doit jamais être masquée par un PDF valide mais incomplet.

### 2.4 États financiers — sécurisation des headers

La route des états financiers vérifie les permissions, charge les données via `loadFiscalStatements` et rend un PDF multi-pages avec contrôles et avertissements métier. Elle renvoie toutefois uniquement MIME et Content-Disposition. Il faut harmoniser :
- `Cache-Control: private, no-store` ;
- `X-Content-Type-Options: nosniff` ;
- `Content-Length` ;
- nom de fichier nettoyé ;
- capture d'erreur avec message non sensible et journal serveur corrélé.

Ne pas supprimer les contrôles ni avertissements comptables existants.

## 3. Logos et ressources

`resolveOrganizationLogoUrl` :
- résout les logos du bucket privé `organization-branding` via URL signée d'une heure ;
- tente le logo inversé lorsque le thème a un fond sombre ;
- reconvertit les anciennes URL Storage publiques/signées en chemin privé pour les re-signer ;
- ne retombe pas sur une ancienne URL publique si elle pointe vers le bucket privé ;
- permet les URL externes non issues du bucket privé.

Tests manquants à ajouter :
- URL signée expirée/renouvelée ;
- objet privé absent ou supprimé ;
- chemin malformé et encodage ;
- URL externe malformée/non HTTP ;
- snapshot finalisé et thème courant contradictoires ;
- erreur Storage transitoire.

## 4. Tests actuellement repérés

- `src/lib/pdf/amount-display-mode.test.tsx` : quatre modes HT/TTC/both/none, vérifie en-tête PDF et marqueur EOF.
- `src/lib/pdf/logo-render.test.tsx` : logo actif/masqué pour facture, devis, bulletin et rapport.
- `src/lib/pdf/presets-render.test.tsx` : rendu des 33 presets, PDF > 1 000 octets, en-tête et EOF.
- `src/app/api/documents/document-access.integration.test.ts` : contrôle d'accès documentaire.
- `src/app/api/documents/style-preview.access.test.ts` : contrôle d'accès à l'aperçu de style.

Ces tests prouvent surtout que le moteur peut générer certains PDFs. Ils ne valident pas encore l'intégralité des réponses HTTP, la bonne gestion d'une erreur de chaque requête, l'intégrité des pièces jointes, le rendu visuel, les retours à la ligne, les débordements de tableaux ni la cohérence exacte entre PDF téléchargé et PDF envoyé.

## 5. Architecture cible recommandée

1. Créer un loader commercial partagé qui charge et normalise document, lignes, client, organisation, paramètres, modèle, snapshot et logo ; il retourne un résultat typé et échoue si une donnée obligatoire est absente.
2. Utiliser exactement ce loader pour PDF et e-mail. Seuls les contrôles d'action et l'envoi Gmail restent propres à leur route.
3. Renforcer `loadPayslip` pour vérifier toutes les erreurs de requête et définir le comportement d'un snapshot manquant pour un bulletin finalisé.
4. Renforcer la route rapport : vérifier toutes les erreurs, refuser les données manquantes, harmoniser le contrat HTTP et capturer les erreurs de rendu.
5. Créer un utilitaire commun de réponse PDF : buffer non vide, signature `%PDF-`, marqueur EOF, Content-Type, Content-Length, Content-Disposition sûr, `private, no-store`, `nosniff`.
6. Créer une fonction de nettoyage des noms de fichiers PDF commune aux téléchargements et pièces jointes.
7. Conserver les moteurs métier spécialisés, mais partager les contrats, contrôles d'intégrité, ressources et headers.
8. Ajouter tests d'intégration par route : accès refusé, document absent, requête secondaire en erreur, logo absent, rendu en erreur, PDF valide, headers, filename et non-cache.
9. Ajouter tests de régression visuelle sur 1, 2 et plusieurs pages, longues descriptions, accents, montants, remises, colonnes HT/TTC, pied de page et snapshots immuables.
10. Comparer les octets ou au minimum les données PDF décodées et les pièces jointes e-mail pour prouver qu'un même document produit le même contenu.

## 6. Ordre de correction

**P0**
- route rapport : arrêter le rendu avec données manquantes et protéger les réponses privées ;
- route e-mail commerciale : contrôler toutes les erreurs de chargement avant d'envoyer ;
- loaders finalisés : empêcher le changement silencieux de présentation lorsque le snapshot manque.

**P1**
- mutualiser le loader commercial ;
- harmoniser les headers, Content-Length et noms de fichiers ;
- uniformiser les erreurs logo/rendu.

**P2**
- tests d'intégrité, pagination et rendu visuel ;
- comparaison PDF téléchargé / PDF joint ;
- mesure des temps de chargement et rendu.

**Statut : constats documentés, aucune route ni migration modifiée dans ce lot.**
