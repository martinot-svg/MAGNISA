# Audit de clôture — Trésorerie MAGNISA

Date de l'audit : 2026-12-07  
Base inspectée : `main` — `87da617fc70d85ef0943eb4af495082863b1ff3a`  
Déploiement associé : Vercel Production `READY`, commit identique.

## Objet et méthode

Audit statique ciblé des parcours de rapprochement bancaire, import, prévisions, navigation, tableaux de bord et contrats de tests. Ce document distingue les éléments visibles dans le code des parcours réellement testés en production. Il ne constitue pas une certification fonctionnelle E2E.

## Résultats vérifiés

### Import des relevés

- L'interface et l'action serveur acceptent uniquement les fichiers CSV UTF-8.
- Limite applicative : 10 Mio pour le fichier, avec limite Server Actions configurée à 12 Mio.
- Le serveur reparcourt le fichier source, applique uniquement les corrections autorisées, contrôle les dates, montants, soldes, doublons, compte et devise.
- Le fichier original est conservé dans le bucket privé `financial-bank-statements`, avec empreinte SHA-256.
- Les lignes importées restent des éléments de preuve à rapprocher ; elles ne créent pas de mouvements financiers.
- XLSX, PDF texte, PDF scanné, OCR et capture caméra ne sont pas implémentés dans le parcours inspecté.

Statut : CSV sécurisé déjà livré ; XLSX/PDF/OCR/caméra à implémenter.

### Suggestions de rapprochement

Le chargement des candidats est borné à 2 000 mouvements du même compte et de la période du relevé. L'interface ne propose que les candidats dont le compte, la date et le montant sont strictement égaux. Il n'existe pas encore de score de similarité ni de classement multicritère dans ce composant.

Statut : rapprochement manuel exact opérationnel dans le code ; suggestions intelligentes à compléter.

Critères à implémenter :
- score explicable combinant montant, date de valeur/date opération, référence, identifiant externe et libellé normalisé ;
- tolérances paramétrables et explicites, sans jamais élargir silencieusement le compte ou la devise ;
- suggestions ambiguës présentées à l'utilisateur, aucune validation automatique ;
- exclusion des mouvements déjà rapprochés et contrôle serveur final via RPC ;
- audit des suggestions acceptées/refusées, sans créer de mouvement.

### Prévisions de trésorerie

La fonction SQL `get_treasury_forecast` est en lecture seule, vérifie l'identité, l'accès à l'organisation, la permission `treasury.view` et les permissions de chaque source. Elle agrège les créances clients, factures fournisseurs, échéances de prêts et paies validées restant à planifier. L'horizon est limité de 7 à 365 jours et la devise de référence est conservée sans conversion FX implicite.

Limites constatées :
- le modèle actuel est une liste d'échéances, pas une projection datée du solde de trésorerie ;
- aucun solde d'ouverture disponible par compte n'est intégré à une courbe de solde prévisionnel ;
- les paies sont affichées séparément comme montants sans date de décaissement ;
- la vue ne permet pas encore de scénarios, de pondération probabiliste ou de comparaison prévision/réalisé.

Statut : base de prévision en lecture seule existante ; audit métier et extension de projection nécessaires.

### Tableau de bord et rapports

Le tableau de bord utilise les 100 derniers mouvements chargés. Les indicateurs d'entrées/sorties sont calculés sur cet échantillon, et non sur une période comptable sélectionnée ou sur l'ensemble de l'historique. La page l'indique pour les listes d'encaissements/décaissements et le journal, mais les KPI du tableau de bord doivent être rendus explicitement datés/échantillonnés ou alimentés par une agrégation serveur fiable.

La section Rapports de Trésorerie ne calcule pas encore de rapports dédiés : elle renvoie vers `/rapports` et `/etats-financiers`. Ces destinations doivent être auditées séparément avant de confirmer leur couverture, leurs filtres, leurs exports et leur cohérence avec les soldes par devise.

Statut : tableau de bord présent ; indicateurs à auditer/cadrer ; rapports dédiés non démontrés par cette inspection.

### Tests et production

Les contrats de tests statiques vérifient la navigation, la sécurité du modèle de prévision, les permissions, la séparation des devises et les règles d'import. Ils ne remplacent pas les tests E2E d'import réel, de rapprochement, de finalisation, de permissions inter-organisations et de rendu responsive.

Le déploiement Vercel Production associé à la base inspectée est confirmé `READY` sur le commit `87da617fc70d85ef0943eb4af495082863b1ff3a`. Cette confirmation d'état de déploiement ne prouve pas à elle seule les parcours fonctionnels après déploiement.

Statut : déploiement vérifié ; contrôle fonctionnel post-déploiement et E2E à compléter.

## Plan de réalisation priorisé

1. Compléter l'audit des rapports, des calculs du tableau de bord et des prévisions.
2. Implémenter un moteur de suggestions de rapprochement explicable, avec validation humaine obligatoire.
3. Ajouter l'import XLSX structuré en réutilisant le modèle de revue et de corrections existant.
4. Ajouter l'extraction des PDF texte, puis les PDF scannés et images via un moteur OCR isolé.
5. Ajouter la capture caméra mobile, avec recadrage/rotation et conservation de l'original.
6. Étendre le modèle de prévision vers une projection de trésorerie datée, avec hypothèses et scénarios visibles.
7. Construire les rapports de trésorerie et leurs exports à partir de sources autorisées et de calculs partagés.
8. Ajouter les tests E2E et vérifier les parcours sur desktop/mobile après déploiement.

## Garde-fous non négociables

- Les relevés, XLSX, PDF et résultats OCR sont des preuves ou propositions, jamais des écritures comptables.
- Aucun import, OCR, rapprochement suggéré ou règle d'apprentissage ne crée seul un encaissement, décaissement ou transfert.
- Validation humaine explicite avant toute correspondance ou correction.
- Recontrôle côté serveur des permissions, de l'organisation, du compte, de la devise, de l'idempotence et des invariants financiers.
- RLS et stockage privé maintenus ; aucune donnée bancaire sensible dans les journaux.
- Toute migration de données doit être justifiée, rejouée sur base isolée et couverte par les contrats de migration avant production.

## Définition de terminé

Un chantier ne passe à « terminé » qu'après code intégré, build validé, tests unitaires/intégration/E2E pertinents réussis, contrôles RLS multi-organisations, responsive, puis vérification du parcours réel sur le déploiement de production.
