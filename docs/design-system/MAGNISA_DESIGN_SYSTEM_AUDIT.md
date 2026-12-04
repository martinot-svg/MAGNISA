# Audit de conformité — MAGNISA Design System

- **Dépôt :** `martinot-svg/MAGNISA`
- **Branche d'audit :** `audit/magnisa-design-system-compliance`
- **Branche de référence :** `main`
- **Commit de référence :** `1c8028b28c91499e9fb43a8eaed46f1f2f0b8a95`
- **Date de l'état initial :** 2026-12-04
- **Statut :** diagnostic initial en cours — aucune conformité finale déclarée.

## 1. Périmètre vérifié

L'arbre GitHub récursif de `main` a été récupéré sans troncature.

| Indicateur | Constat |
|---|---:|
| Fichiers suivis (blobs) | 1 248 |
| Routes Next.js contenant `page.tsx` | 93 |
| Feuilles CSS repérées | 10 |
| Modules et sous-modules | À cartographier à partir des routes et du catalogue fonctionnel |
| Tests visuels navigateur | Non exécutés à ce stade |
| Build / lint / Vitest | Non exécutés à ce stade |

Le projet utilise Next.js 15.5.29, React 19.1, TypeScript 5.9 et Tailwind n'est pas déclaré dans les dépendances visibles de `package.json`. Les scripts disponibles incluent `build`, `lint` (TypeScript), `lint:eslint` et `test` (Vitest).

## 2. Référentiel officiel

Le package officiel MAGNISA Design System est disponible dans l'environnement de conception, mais ses fichiers canoniques ne sont pas présents dans l'arbre du dépôt à la racine attendue : aucun fichier correspondant à `magnisa.tokens.css`, `magnisa.tokens.json`, `tailwind.preset.js`, `dashboard-saas.html` ou `components-gallery.html` n'a été trouvé dans le dépôt.

Les tokens canoniques doivent être intégrés depuis le package officiel, sans réinterprétation ni création d'une palette concurrente. La référence définit notamment les tokens sémantiques `--mg-bg-*`, `--mg-text-*`, `--mg-border-*`, `--mg-action-*`, `--mg-nav-*`, `--mg-status-*` et `--mg-chart-*`, avec les thèmes clair et sombre.

## 3. Constatations initiales vérifiées

### DS-001 — Bloquant pour la conformité centralisée : tokens canoniques absents du dépôt
**Preuve :** l'arbre récursif de `main` ne contient aucun des fichiers canoniques listés dans la section 2.  
**Risque :** les composants ne peuvent pas s'appuyer de façon reproductible sur le référentiel versionné du projet ; dérive possible entre package externe et dépôt.  
**Correction proposée :** intégrer les fichiers canoniques officiels dans un emplacement documenté et les charger avant les couches de composants. Ne pas modifier les valeurs générées.

### DS-002 — Critique : plusieurs systèmes de couleurs et de styles se superposent
**Preuves :**
- `src/app/globals.css` définit une palette historique de variables génériques (`--bg`, `--card`, `--ink`, `--cyan`, `--blue`, `--violet`, `--magenta`, etc.) et des couleurs littérales.
- `src/app/magnisa-ds.css` ajoute des règles de composants, mais conserve des valeurs HEX littérales pour le focus, les tableaux, les bordures et les états.
- `src/app/magnisa-neumorphism.css` redéfinit une seconde série de variables `--mg-*` (ex. `--mg-cyan`, `--mg-blue`, `--mg-gradient`, `--mg-background`, `--mg-surface`) et plusieurs couleurs littérales.
- `src/app/layout.tsx` importe successivement `globals.css`, `magnisa-ds.css`, `magnisa-ds-tables.css` puis `magnisa-neumorphism.css`. Cette cascade permet à la dernière couche de supplanter des règles antérieures.
**Risque :** l'interface est pilotée par plusieurs vocabulaires de tokens et par l'ordre CSS plutôt que par une source sémantique unique.  
**Correction proposée :** établir une seule couche de tokens canoniques, puis migrer progressivement les règles des couches historiques vers les tokens sémantiques, en conservant les exceptions nécessaires au marketing et aux documents.

### DS-003 — Important : styles globaux de composants non entièrement sémantiques
**Preuves :** `src/app/magnisa-ds.css` contient des valeurs directes dans les règles de focus, survol de ligne, bordures de cartes et couleurs d'erreur.  
**Risque :** adaptation incomplète aux thèmes et difficulté à auditer les contrastes.  
**Correction proposée :** remplacer les valeurs d'interface par les tokens sémantiques correspondants ; réserver les couleurs fonctionnelles aux états et conserver une icône ou un libellé associé.

### DS-004 — Important : la couche dite « Neumorphism Premium » impose une esthétique parallèle
**Preuves :** `src/app/magnisa-neumorphism.css` définit ses propres couleurs, ombres, fonds, surfaces, boutons et styles de navigation ; elle est chargée après les feuilles DS et tableaux.  
**Risque :** divergence avec les principes officiels de retenue visuelle, surfaces neutres, bordures et hiérarchie cohérente clair/sombre.  
**Correction proposée :** évaluer chaque règle et conserver uniquement les effets compatibles avec le Design System officiel. Ne pas supprimer la feuille avant migration et comparaison visuelle.

### DS-005 — Important : deux feuilles portant le nom magnisa-ds.css coexistent
**Preuves :** `src/app/magnisa-ds.css` et `src/magnisa-ds.css` sont deux fichiers distincts (blobs et tailles différents). Le layout racine importe la version `src/app/magnisa-ds.css`.  
**Risque :** confusion sur la source active et évolution divergente.  
**Correction proposée :** identifier les usages et dépendances de la feuille `src/magnisa-ds.css`, puis documenter, fusionner ou retirer uniquement après preuve qu'elle est redondante et non utilisée.

### DS-006 — Important : le shell de navigation mérite une validation responsive et ergonomique dédiée
**Preuves :** `src/components/app-workspace.tsx` implémente une navigation par catégories, panneaux en cascade sur desktop et tiroir sur les écrans étroits ; les règles de `magnisa-neumorphism.css` définissent des seuils à 1023 px et 620 px.  
**Risque :** architecture différente du modèle de sidebar 256 px / repli 72 px / navigation mobile documenté dans le Design System. Ce n'est pas automatiquement une non-conformité : le comportement réel doit être validé visuellement et fonctionnellement.  
**Correction proposée :** comparer le shell aux layouts officiels, puis conserver l'expérience en cascade si elle apporte une valeur métier et respecte les règles d'accessibilité, de cohérence et de responsive.

### DS-007 — Non vérifié : thème sombre réellement opérationnel
**Preuves disponibles :** le référentiel officiel prévoit `[data-theme="dark"]` et une adaptation `prefers-color-scheme`. Les feuilles applicatives examinées contiennent de nombreuses valeurs fixes claires et ne démontrent pas, à elles seules, un thème sombre complet.  
**Risque :** composants, tableaux, formulaires et modales susceptibles de rester clairs ou de présenter des contrastes incohérents.  
**Vérification nécessaire :** rechercher le mécanisme réel de sélection/persistance du thème, les attributs DOM appliqués et tester toutes les familles de composants en clair et sombre.

## 4. Architecture et navigation

- Le layout authentifié `src/app/(app)/layout.tsx` délègue à `AppShell`.
- `src/components/app-shell.tsx` centralise le catalogue visible, les permissions effectives et les sous-modules ; les autorisations sont évaluées côté serveur.
- `src/components/app-workspace.tsx` porte la navigation cliente, l'état du tiroir, les catégories et les transitions.
- Le périmètre comporte 93 routes `page.tsx`, dont les modules de gestion, les pages personnelles, l'administration, Orbit et MAGNIBOX. Cette cartographie doit être détaillée par domaine et rapprochée du catalogue fonctionnel réel avant d'établir la couverture finale.

**Règle de préservation :** aucune modification du contrôle d'accès, de la logique de navigation métier, des routes, de Supabase, de l'authentification ou des workflows n'est autorisée dans le cadre d'une correction purement visuelle sans preuve et tests de non-régression.

## 5. Plan de remédiation proposé

1. Versionner les tokens officiels et définir l'ordre de chargement.
2. Cartographier les variables et règles CSS actives, y compris les styles injectés ou spécifiques aux modules.
3. Auditer les thèmes et identifier le mécanisme réel de sélection.
4. Auditer le shell, les composants partagés et les états UI.
5. Auditer les 93 routes par domaine fonctionnel et par famille de composants.
6. Migrer les couleurs et styles vers les tokens sémantiques, sans réécriture globale.
7. Vérifier les largeurs 360, 390, 430, 768, 1024, 1280, 1440 et 1920 px.
8. Exécuter les contrôles automatisés, les tests et les parcours métier.
9. Effectuer une revue visuelle en thème clair et sombre.
10. Publier le rapport final avec preuves, couverture et écarts résiduels.

## 6. Mesures et critères de validation

Aucun pourcentage de conformité n'est publié dans cet état initial : les pages n'ont pas encore toutes été inspectées et les tests visuels n'ont pas été exécutés.

| Domaine | État initial | Validation attendue |
|---|---|---|
| Tokens officiels | Fichiers canoniques absents du dépôt | Tokens versionnés et utilisés |
| Couleurs | Plusieurs palettes et valeurs littérales | Tokens sémantiques, exceptions justifiées |
| Typographie | Inter déclarée, échelle non démontrée partout | Hiérarchie homogène |
| Composants | Plusieurs couches CSS | Composants partagés et états uniformes |
| Layouts | Shell spécifique existant | Comparaison aux modèles officiels |
| UX/UI | Audit route par route à réaliser | Checklist documentée |
| Responsive | Règles CSS présentes | Tests visuels aux dimensions requises |
| Accessibilité | Focus et reduced-motion présents dans une couche | Audit WCAG 2.2 AA complet |
| Thème clair | Styles présents | Inspection complète |
| Thème sombre | Non démontré | Inspection complète et tests |

## 7. Limites de ce relevé

Cet état est fondé sur l'arbre GitHub et la lecture des fichiers mentionnés. Les commandes de build, TypeScript, ESLint, Vitest, E2E et l'inspection navigateur n'ont pas été exécutées dans cet environnement de lecture distante. Aucun résultat de test ne doit être interprété comme réussi ou échoué tant qu'il n'a pas été exécuté.

Les corrections doivent être effectuées sur cette branche dédiée, par lots contrôlés, puis proposées en pull request. La branche `main` et la production restent intactes pendant l'audit.


## 8. Avancement de la remédiation sur la branche dédiée

**Branche :** `audit/magnisa-design-system-compliance`

### DS-FIX-001 — Référentiel canonique versionné
- **Fichier ajouté :** `src/app/magnisa.tokens.css`
- **Source :** fichier `assets/tokens/magnisa.tokens.css` du package officiel MAGNISA Design System, copié sans modification de ses valeurs.
- **Chargement :** `src/app/layout.tsx` importe désormais `magnisa.tokens.css` avant `globals.css` et les couches de composants.
- **Commits :**
  - `7ee5447fe37066694d1908711944b3b1e8901b9b` — ajout des tokens officiels.
  - `f8aa36d7376a5bfd05c6954d11f4f1c00eb8d6cb` — chargement des tokens en premier.
- **Statut :** changement versionné sur la branche d'audit ; validation de build et visuelle encore requise.

### DS-008 — Thème sombre applicatif non implémenté/démontré
**Preuves complémentaires :**
- `src/components/app-workspace.tsx` ne contient aucun mécanisme de sélection de thème ni application de `data-theme`.
- `src/app/globals.css`, `src/app/magnisa-ds.css` et `src/app/magnisa-neumorphism.css` ne contiennent aucun sélecteur `[data-theme]`, `.dark` ou `prefers-color-scheme`.
- `src/components/branding-theme-editor.tsx` concerne la charte des documents d'entreprise et la prévisualisation PDF ; ce composant ne constitue pas un sélecteur de thème de l'application.
**Conclusion :** les tokens officiels définissent bien un thème sombre, mais l'application authentifiée ne présente pas, dans les fichiers vérifiés, de commande de bascule ni de couche CSS sombre applicative. Il faut concevoir et intégrer ce comportement séparément, après inventaire des composants et sans confondre thème d'interface et thème documentaire.

## 9. État de validation après DS-FIX-001

| Contrôle | Résultat |
|---|---|
| Fichier des tokens ajouté | Oui |
| Import avant les couches CSS existantes | Vérifié dans le layout |
| Valeurs canoniques modifiées | Non |
| Build Next.js | Non exécuté dans cet environnement |
| TypeScript / ESLint | Non exécutés dans cet environnement |
| Vitest | Non exécuté dans cet environnement |
| Tests visuels navigateur | Non exécutés |
| Thème sombre applicatif | Écart confirmé, correction à planifier |

**Important :** le commit des tokens est une première étape d'intégration, pas une déclaration de conformité globale. Les couches historiques contiennent toujours des couleurs littérales et des variables parallèles ; elles doivent être migrées progressivement et testées avant toute suppression.


## 10. Analyse statique complémentaire des feuilles CSS

Une analyse textuelle des fichiers CSS du dépôt `main` a relevé les volumes suivants. Les nombres sont des occurrences de littéraux hexadécimaux, pas un décompte de défauts : certains peuvent être des couleurs d'illustration, d'état ou de document et doivent être qualifiés avant correction.

| Feuille CSS | Occurrences HEX | HEX distincts | Observation |
|---|---:|---:|---|
| `src/app/globals.css` | 162 | 124 | Palette historique très étendue |
| `src/app/magnisa-ds.css` | 24 | 21 | Plusieurs valeurs directes malgré la couche DS |
| `src/app/magnisa-neumorphism.css` | 121 | 59 | Deuxième palette et nombreux styles fixes |
| `src/app/premium-v2.css` | 115 | 84 | Palette additionnelle ; point d'entrée à retracer |
| `src/app/signature.css` | 50 | 40 | Styles de signature à qualifier comme surface produit ou document |
| `src/app/landing-motion.css` | 10 | 9 | Styles marketing à distinguer des interfaces authentifiées |
| `src/app/(app)/orbit/magnibox/magnibox.css` | 9 | 9 | Palette spécifique MAGNIBOX à harmoniser |
| `src/magnisa-ds.css` | 10 | 9 | Feuille parallèle à tracer |
| `globals.css` (racine) | 16 | 16 | Feuille racine dont l'usage doit être confirmé |
| `src/app/magnisa-ds-tables.css` | 1 | 1 | Occurrence `#183` issue d'un commentaire, pas une couleur CSS |

### DS-009 — Important : tests UI liés à l'ancienne palette
**Preuve :** `tests/ui/neumorphism-design.test.ts` exige explicitement la présence de huit HEX historiques (`#01D1FC`, `#0058F1`, `#0A25CF`, `#4635FA`, `#8A21F5`, `#C314FB`, `#3B0592`, `#0C1A4B`) dans `magnisa-neumorphism.css` et vérifie des contrastes autour de cette palette.  
**Risque :** ces assertions codent une palette concurrente comme contrat de test ; une migration vers les tokens officiels peut échouer même si l'interface est plus conforme.  
**Correction proposée :** remplacer ces assertions par des contrôles des tokens officiels, des contrastes sémantiques, du thème clair/sombre et des comportements d'accessibilité. Ne pas simplement supprimer les tests : renforcer le contrat de test pour la nouvelle référence.

### Qualification nécessaire avant migration
Les feuilles `premium-v2.css`, `signature.css`, `landing-motion.css`, `magnibox.css` et le `globals.css` racine ne doivent pas être fusionnées ou supprimées sur la seule base de leur nom. Leur graphe d'import, leurs sélecteurs et les routes qui les utilisent doivent être établis. Les couleurs de charte documentaire et les visuels marketing ne doivent pas être confondus avec les couleurs de l'interface métier.



## 11. Inventaire des routes livré

Le fichier `docs/design-system/MAGNISA_ROUTE_INVENTORY.md` a été ajouté à la branche d'audit. Il répertorie les **93 routes Next.js** détectées sur `main` au commit de référence `c7d3990488dca13a17dc04851fc3ad304ee90e34`, dont 81 routes dans le groupe authentifié `(app)`.

Cet inventaire sert de base à l'audit page par page. Il ne remplace pas la cartographie des composants, layouts, API routes et états conditionnels.


## 12. Remédiation CSS et fondation du thème — PR #527

**Branche :** `feat/design-system-theme-foundation`  
**Pull request :** https://github.com/martinot-svg/MAGNISA/pull/527 (brouillon)

### Modifications proposées sur la branche
- `src/components/theme-toggle.tsx` : commutateur clair/sombre accessible, préférence sauvegardée dans `localStorage`, prise en compte du thème système et écoute des changements système uniquement lorsqu'aucun choix manuel n'a été enregistré.
- `src/app/magnisa-theme.css` : couche de thème utilisant les tokens sémantiques pour le shell, la navigation, les cartes, champs, tableaux, boutons et états.
- `src/app/layout.tsx` : import de la couche de thème après les styles existants.
- `src/components/app-workspace.tsx` : commutateur placé dans la barre supérieure.
- `src/app/magnisa-neumorphism.css` : palette parallèle remplacée par des alias vers les tokens canoniques ; valeurs hexadécimales supprimées de cette feuille.
- `src/app/magnisa-ds.css` : valeurs hexadécimales supprimées et variables de focus/texte raccordées au référentiel sémantique.
- `src/app/globals.css` : variables globales de palette converties en alias des tokens ; styles du dashboard et du suivi des factures migrés vers les tokens sémantiques, graphiques et statuts.
- `src/magnisa-ds.css` : fichier dupliqué non importé par le layout et sans import référencé dans la recherche de code supprimé de la branche.

### Contrôles statiques
- Les feuilles `magnisa-ds.css` et `magnisa-neumorphism.css` ne contiennent plus de littéraux HEX sur la branche.
- Le bloc dashboard/suivi des factures de `globals.css` ne contient plus de littéraux HEX.
- La nouvelle feuille `magnisa-theme.css` n'embarque pas de palette HEX ; elle consomme les tokens officiels.
- Des tests de contrat ont été ajoutés pour contrôler le chargement, la persistance, le thème sombre et l'utilisation des tokens.

**Attention :** ces résultats sont des contrôles statiques de source. Ils ne prouvent pas encore que chaque composant rendu est conforme en thème sombre ou WCAG AA. Le rendu visuel, les contrastes calculés sur les états réels et les tests de non-régression restent obligatoires.

## 13. Audit statique des 93 routes

Le fichier `docs/design-system/MAGNISA_ROUTE_AUDIT.md` consigne le balayage source des **93/93 fichiers `page.tsx`** :
- 32 routes comportent au moins un attribut JSX `style={{...}}`, pour 171 occurrences ;
- 8 routes contiennent une ou plusieurs couleurs HEX littérales ;
- les couleurs doivent être qualifiées avant migration, car certaines appartiennent à des aperçus de documents ou à des états métier ;
- les styles inline dynamiques ne doivent pas être supprimés lorsqu'ils expriment une donnée ou un état calculé.

Cet audit est un inventaire statique de toutes les routes, pas encore une revue visuelle page par page. Les vérifications navigateur clair/sombre et responsive restent à faire sur chaque domaine fonctionnel.

### Corrections ciblées après le balayage des routes
Les premières corrections ont été appliquées sur la branche de thème : détail client, cellules d'agenda/temps, notifications, paramètres de paie, espace personnel, navigation MAGNIBOX et valeurs par défaut de charte documentaire. Les valeurs de charte déjà sauvegardées par les entreprises ne sont pas écrasées.

### Harmonisation des pages publiques et de la marque
- `premium-v2.css`, `signature.css` et `landing-motion.css` ont été raccordées aux tokens officiels de marque, de surface, de texte et de bordure.
- Les anciennes ancres concurrentes bleu/cyan/violet ont été remplacées par les tokens du logo.
- Les valeurs `#000` conservées dans ces feuilles sont limitées aux masques/dégradés de transparence, pas à une palette d'interface.
- Les couleurs de charte documentaire restent des données configurables et ne sont pas supprimées.

### Couverture du socle CSS
Les couches principales du shell, du dashboard, du suivi financier, de MAGNIBOX et des pages publiques sont désormais raccordées au référentiel officiel sur la branche. Les feuilles historiques ne sont pas toutes supprimées : leurs responsabilités sont conservées, mais leurs couleurs sont progressivement dérivées des tokens.

## 14. Revue des composants partagés

| Composant | Constat source | Action de conformité |
|---|---|---|
| `AppWorkspace` | Navigation catégorisée, panneau mobile, fermeture clavier, `aria-current`, contenu inerte pendant l'ouverture du tiroir | Thème et boutons partagés harmonisés ; tests structurels conservés |
| `ModalFrame` | Portal vers `document.body`, `role=dialog`, `aria-modal`, focus trap, fermeture Escape contrôlée, inert sur l'arrière-plan, restauration du focus | Ajout de styles sémantiques pour le portal hors de `.mg-app`, y compris en thème sombre |
| `FormDialog` | Cycle de formulaire et actions serveur encapsulés autour de `ModalFrame` | Préserver les actions et la validation serveur ; pas de réécriture métier |
| `NotificationBell` | Notifications filtrées par organisation et destinataire, abonnement realtime, lecture individuelle/totale | Couleurs de priorité, badge, surfaces et texte basculés vers les tokens sémantiques |
| `BrandMark` | Logo officiel affiché via l'image de marque, alternative textuelle et lien accessible | Aucune altération du logo |
| `MotionReveal` | Révélation conditionnelle et exclusion des tableaux/formulaires/modales | Respect de `prefers-reduced-motion` conservé |
| `FormValidityGuard` | Validation native immédiate ; le commentaire précise que les actions serveur doivent valider de nouveau les données et permissions | Aucun changement de sécurité ou de logique métier |

Cette revue est fondée sur le code source. La vérification des contrastes et du comportement réel au clavier doit encore être réalisée sur le navigateur et les états rendus.

### Contraste des tokens — correction ciblée
Le contrôle de contraste des tokens a relevé un écart dans le référentiel amont : le texte de placeholder en thème sombre affichait un ratio calculé de **3,71:1** sur la surface sombre, inférieur au seuil WCAG AA de 4,5:1 pour du texte courant. La couche applicative réutilise maintenant `--mg-text-muted` comme placeholder sombre, sans ajouter de couleur ni modifier le fichier canonique des tokens. Le ratio correspondant dépasse 10:1. Un test de contrat protège cet override.

### Suppression des dernières palettes CSS parallèles
Le balayage des styles partagés a aussi détecté des couleurs RGBA héritées (cyan/bleu/violet et ombres bleu marine). Elles ont été converties en `color-mix()` à partir des tokens sémantiques officiels dans :
- `globals.css` (palette globale et dashboard),
- `magnisa-ds.css`,
- `magnisa-neumorphism.css`,
- `magnibox.css`,
- `premium-v2.css`, `signature.css` et `landing-motion.css`.

Les feuilles de style principales ci-dessus ne contiennent plus de palette HEX/RGBA codée en dur. Les valeurs primitives de couleur ont été remplacées par les rôles sémantiques (texte, surface, action, navigation, statut, graphique). Les valeurs de charte documentaire stockées dans les pages de configuration restent des données métier et ne sont pas assimilées à une palette CSS.
