# MAGNISA — Audit DS-01 / MOB-01 / OBS-01

Date de constat : 16 décembre 2026  
Branche de référence : `main` après fusion NAV-01 (#594).  
Nature : audit statique du dépôt et vérification des tests/workflows existants. Ce document ne prétend pas certifier la production.

## DS-01 — Design system

### Éléments confirmés
- Les tokens sont bien présents dans `src/app/magnisa.tokens.css` (contrairement à l'ancien diagnostic initial du 4 décembre, désormais obsolète).
- Le layout racine charge les tokens avant `globals.css`, puis les couches DS, tables et neumorphism.
- `tests/ui/neumorphism-design.test.ts` vérifie notamment les ancres de palette, les tokens sémantiques clair/sombre, les ratios de contraste calculés pour les couples de tokens testés, la navigation clavier, le thème, les zones tactiles et les préférences de mouvement.
- Les couches de style actives sont `magnisa.tokens.css`, `globals.css`, `magnisa-ds.css`, `magnisa-ds-tables.css`, `magnisa-neumorphism.css` et `magnisa-theme.css`.

### Risques / limites
- Les assertions de contraste des tokens ne démontrent pas la conformité de chaque combinaison réelle de composants, états, contenus, tableaux, graphiques et modales.
- Plusieurs feuilles CSS coexistent et l'ordre de cascade peut masquer des règles antérieures. Le contrôle de régression doit porter sur le rendu calculé, pas seulement la présence des variables.
- La documentation `docs/design-system/MAGNISA_DESIGN_SYSTEM_AUDIT.md` date du 4 décembre et contient une affirmation erronée selon laquelle les tokens canoniques seraient absents. Elle doit être révisée pour refléter l'état actuel du dépôt.
- Une conformité WCAG 2.2 AA complète n'est pas déclarée.

### Actions
1. Actualiser le document d'audit historique.
2. Produire une matrice de composants/états : normal, hover, focus, disabled, error, success, clair, sombre.
3. Mesurer les contrastes sur les couleurs calculées, y compris les overlays et composants tiers.
4. Auditer zoom 200 %, focus visible, ordre de tabulation, annonces lecteurs d'écran et tableaux denses.
5. Réduire progressivement les couleurs littérales sans réécriture massive de CSS.

## MOB-01 — Responsive et mobilité

### Couverture automatisée repérée
- Le smoke test général `scripts/ci/responsive-ui-smoke.mjs` couvre 13 tailles de 360 px à 2560 px, la navigation, des KPI et les débordements horizontaux.
- Le smoke test Trésorerie couvre 16 largeurs/hauteurs définies dans le script et contrôle plusieurs destinations, menus, navigation et débordements.
- Le workflow CI contient aussi un audit responsive par modules ERP.
- Le CSS du shell prend en charge les safe areas, les contrôles tactiles de 44 px et les règles `prefers-reduced-motion`.
- La navigation mobile met en œuvre un dialogue, la gestion Escape et un état `inert` pour la navigation masquée.

### Limites
- Playwright en viewport émulé n'est pas un essai sur appareils physiques.
- Les scénarios ne prouvent pas encore le comportement complet sur Safari iOS, Chrome Android, clavier virtuel, rotation, zoom, connexion lente et lecteurs d'écran.
- Les formulaires complexes, modales imbriquées, pièces jointes et tableaux très larges nécessitent des parcours dédiés.

### Actions
1. Conserver les tests viewport comme garde-fous CI.
2. Ajouter un parcours mobile de bout en bout sur les formulaires et la navigation, après validation FORM-01.
3. Tester les safe areas, le clavier virtuel, la rotation et le zoom sur appareils réels.
4. Vérifier l'absence de scroll horizontal involontaire et la conservation des actions métier.

## OBS-01 — Observabilité et mesure des performances

### Constat
- Aucun usage de `PerformanceObserver`, `web-vitals`, `largest-contentful-paint` ou `layout-shift` n'a été retrouvé dans le code interrogé.
- Les workflows existants exécutent des builds, tests, tests navigateur et contrôles de sécurité ; ils ne constituent pas une télémétrie p75/p95 de production.
- Les objectifs LCP, INP et CLS du plan directeur ne peuvent donc pas être déclarés atteints sur la seule base de la CI.

### Actions
1. Définir une collecte minimale LCP, INP, CLS, TTFB et navigation, sans contenu utilisateur, données métier, query strings ni identifiants d'organisation.
2. Établir un endpoint de collecte protégé contre l'abus, avec validation stricte, limites de débit, rétention courte et politique de confidentialité.
3. Échantillonner et agréger par type de route/appareil, pas par utilisateur.
4. Séparer les mesures laboratoire (Playwright) des mesures terrain (RUM).
5. Publier p50/p75/p95 et taux d'erreur, avec seuils d'alerte et comparaison avant/après.

## Priorités de remédiation

| Priorité | Action | Dépendance |
|---|---|---|
| P1 | RUM minimal et privacy-safe | Décision de rétention et stockage |
| P1 | Actualiser l'audit DS historique | Aucune |
| P1 | Parcours mobile FORM-01 | PR #596 validée |
| P2 | Audit contrastes composants réels | Matrice composants/états |
| P2 | Tests appareils physiques | Appareils et comptes de recette |
| P2 | Tableaux responsive et zoom 200 % | Fixtures métier isolées |

## Critères de clôture

- DS : tests tokens + contraste calculé + audit réel des composants + thèmes clair/sombre.
- MOB : CI viewport + parcours mobile métier + validation appareils réels.
- OBS : collecte terrain privacy-safe, tableaux p75/p95, alertes et preuve de fonctionnement.
- Les objectifs de performance sont déclarés atteints uniquement après mesures reproductibles et représentatives.
