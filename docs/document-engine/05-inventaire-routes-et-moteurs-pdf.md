# Inventaire initial des routes et moteurs PDF MAGNISA

**Date :** 18 décembre 2026  
**Référence :** branche `main`, commit `b582020d83abf6f20ec73339976d681eac8cf2de`.  
**Méthode :** recherche de symboles PDF et inspection des routes ciblées. Inventaire initial, pas encore une cartographie exhaustive de tous les exports (Excel, CSV, pièces jointes et documents générés côté navigateur).

## 1. Moteurs PDF repérés

| Domaine | Fichiers principaux | Moteur / rôle |
|---|---|---|
| Factures et devis | `src/lib/pdf/document.tsx` | `@react-pdf/renderer`, composant partagé `PdfDocument` et fonction `renderPdf` |
| Bulletins de paie | `src/lib/pdf/payslip.tsx` | `@react-pdf/renderer`, fonction `renderPayslipPdf` |
| Rapport de gestion | `src/lib/pdf/report.ts`, `src/app/api/reports/summary/pdf/route.ts` | `@react-pdf/renderer`, composant `Report` |
| États financiers comptables | `src/app/api/accounting/fiscal-years/[id]/statements/pdf/route.tsx` | Composition PDF spécifique à l'état financier, via `@react-pdf/renderer` |
| Aperçu de style | `src/app/api/documents/style-preview/route.ts` | PDF temporaire sans données métier, via `@react-pdf/renderer` |
| Lecture/import de relevés | `src/lib/treasury/bank-statement-document.ts`, `src/lib/treasury/bank-statement-document-server.ts` | `pdfjs-dist` pour lire/analyser les PDF entrants, pas un générateur de documents métier |

La recherche n'a pas identifié d'utilisation applicative directe de jsPDF. La présence de dépendances ou d'outils de lecture PDF ne signifie pas qu'ils génèrent les documents commerciaux.

## 2. Routes identifiées

### 2.1 Documents commerciaux

- `GET /api/documents/[type]/[id]/pdf` : devis et factures ; contrôle organisation, permissions, données, modèle et snapshot d'apparence ; rendu par `renderPdf`.
- `POST /api/documents/[type]/[id]/email` : recharge les données commerciales et appelle le même `renderPdf` pour la pièce jointe.
- `POST /api/documents/style-preview` : aperçu d'un thème non enregistré, sans données métier.

Le rendu PDF commercial est mutualisé entre aperçu/téléchargement/print et pièce jointe au niveau de la fonction de rendu. En revanche, la collecte des données et la résolution du contexte sont répétées dans la route PDF et la route e-mail ; elles doivent être rapprochées pour réduire le risque de divergence.

### 2.2 Paie

- `GET /api/payroll/payslips/[id]/pdf` : charge le bulletin via `loadPayslip`, vérifie l'autorisation d'export et appelle `renderPayslipPdf`.
- `POST /api/payroll/payslips/[id]/email` : impose un statut validé/partiellement payé/payé, contrôle le destinataire et utilise le même `renderPayslipPdf`.

Les deux parcours partagent le moteur de rendu et le chargement métier. Le parcours PDF et le parcours e-mail doivent être testés sur le même snapshot historique.

### 2.3 Rapports et comptabilité

- `GET /api/reports/summary/pdf` : rapport de gestion généré par `Report`.
- `GET /api/accounting/fiscal-years/[id]/statements/pdf` : état financier comptable avec composition spécialisée (bilan, tableaux et contrôles).

Ces documents ont des structures métier différentes. Ils peuvent garder des composants de domaine spécialisés tout en partageant les utilitaires de formatage, l'identité de l'entreprise, les ressources, la pagination, les contrôles de sortie et les tests.

## 3. Points positifs constatés

- Les factures/devis utilisent un moteur PDF commun.
- Les routes commerciales vérifient l'organisation et les permissions avant la génération.
- Les factures/devis finalisés peuvent reprendre un snapshot d'apparence ; les brouillons utilisent les paramètres actuels.
- Les bulletins utilisent un chargeur métier commun pour le PDF et l'e-mail.
- Plusieurs routes définissent déjà `application/pdf`, `Cache-Control: private, no-store` et `X-Content-Type-Options: nosniff`.
- Des tests PDF existent : validité des en-têtes/fin de fichiers, modèles, logos et modes d'affichage.

## 4. Points à vérifier ou améliorer

1. **Chargement commercial dupliqué :** extraire un service serveur unique de chargement/normalisation utilisé par le PDF et l'e-mail, sans changer les permissions.
2. **Rapport de gestion :** la route observée ne vérifie pas explicitement les erreurs retournées par toutes les requêtes de données avant rendu ; ajouter un contrôle strict pour éviter un rapport partiel présenté comme valide.
3. **En-têtes de réponse :** harmoniser `Content-Type`, `Content-Length`, `Content-Disposition`, `Cache-Control: private, no-store` et `X-Content-Type-Options: nosniff` selon le type de réponse.
4. **Intégrité :** tester buffer non vide, signature PDF, EOF, MIME, nom de fichier sûr et échec de génération.
5. **Ressources :** tester logo manquant, URL expirée, fichier privé inaccessible et logo d'une autre organisation.
6. **Multipages :** tester tableaux longs, pied de page, numéros de page, lignes coupées et mention de montant en lettres.
7. **Cohérence :** comparer le texte et les montants du PDF téléchargé et de la pièce jointe réellement envoyée.
8. **Règles métier :** ne pas faire utiliser au moteur commun des statuts, montants ou snapshots identiques lorsqu'ils diffèrent selon le document.

## 5. Tests existants repérés

- `src/lib/pdf/amount-display-mode.test.tsx`
- `src/lib/pdf/logo-render.test.tsx`
- `src/lib/pdf/presets-render.test.tsx`
- `src/app/api/documents/document-access.integration.test.ts`
- `src/app/api/documents/style-preview.access.test.ts`
- `src/lib/document-permissions.test.ts`
- `src/lib/document-permissions.matrix.test.ts`

Ces tests couvrent une partie du rendu et des accès. Ils ne démontrent pas encore la parité complète de tous les exports et pièces jointes.

## 6. Décision d'architecture

Conserver des composants de rendu spécialisés par domaine (facture/devis, paie, rapport, état comptable) mais mutualiser les contrats, utilitaires et contrôles transversaux. Le but n'est pas de forcer tous les documents dans un unique composant visuel, mais de garantir une source de données et des contrôles de sortie cohérents pour chaque document.
