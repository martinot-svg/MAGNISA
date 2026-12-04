# Audit statique des 93 routes MAGNISA

- Dépôt : `martinot-svg/MAGNISA`
- Base : branche `main` après fusion de la PR #526
- Méthode : lecture des 93 fichiers Next.js `page.tsx` et comptage des styles en ligne et couleurs hexadécimales dans le code source.
- Périmètre : source des pages ; cet audit n'est pas un test visuel navigateur ni une validation fonctionnelle des parcours.

## Résumé

| Mesure | Résultat |
|---|---:|
| Routes `page.tsx` analysées | 93 / 93 |
| Routes contenant au moins un `style={{...}}` | 32 |
| Occurrences `style={{...}}` | 171 |
| Routes contenant des couleurs HEX littérales | 8 |
| Routes ayant des couleurs sémantiques MAGNISA explicites dans le TSX | Aucune détectée dans le premier contrôle |
| Tests visuels par route | À effectuer |

Les styles en ligne ne sont pas tous des écarts : ils peuvent porter des dimensions calculées, une progression ou une position dynamique. Ils doivent être qualifiés, pas supprimés en bloc. Les couleurs HEX peuvent aussi être légitimes dans un aperçu de document ou un paramétrage de charte ; leur usage doit être séparé des couleurs de l'interface.

## Routes avec styles en ligne

Le nombre indiqué correspond aux occurrences de l'attribut JSX `style={{...}}`, pas au nombre de couleurs.

| Route | Occurrences |
|---|---:|
| `src/app/(app)/analyse/page.tsx` | 4 |
| `src/app/(app)/bibliotheque-documents/page.tsx` | 17 |
| `src/app/(app)/clients/[id]/page.tsx` | 13 |
| `src/app/(app)/commandes/page.tsx` | 3 |
| `src/app/(app)/commissions/page.tsx` | 2 |
| `src/app/(app)/devis/[id]/page.tsx` | 1 |
| `src/app/(app)/factures/[id]/page.tsx` | 3 |
| `src/app/(app)/identite-documents/page.tsx` | 1 |
| `src/app/(app)/modeles-documents/page.tsx` | 6 |
| `src/app/(app)/mon-profil/page.tsx` | 3 |
| `src/app/(app)/orbit/action/page.tsx` | 3 |
| `src/app/(app)/orbit/action/taches/page.tsx` | 3 |
| `src/app/(app)/orbit/magnibox/agenda/page.tsx` | 10 |
| `src/app/(app)/orbit/magnibox/domaines/[domainId]/page.tsx` | 1 |
| `src/app/(app)/orbit/magnibox/page.tsx` | 2 |
| `src/app/(app)/orbit/planner/page.tsx` | 1 |
| `src/app/(app)/orbit/time/page.tsx` | 7 |
| `src/app/(app)/paie/bulletins/[id]/page.tsx` | 1 |
| `src/app/(app)/paie/page.tsx` | 4 |
| `src/app/(app)/paie/parametres/page.tsx` | 10 |
| `src/app/(app)/paie/veille-reglementaire/page.tsx` | 2 |
| `src/app/(app)/parametres/page.tsx` | 11 |
| `src/app/(app)/prestations-recurrentes/page.tsx` | 1 |
| `src/app/(app)/reservations/page.tsx` | 2 |
| `src/app/(app)/services/page.tsx` | 8 |
| `src/app/(app)/tresorerie/page.tsx` | 6 |
| `src/app/(app)/utilisateurs/page.tsx` | 8 |
| `src/app/budget-personnel/page.tsx` | 11 |
| `src/app/espace-personnel/page.tsx` | 19 |
| `src/app/login/page.tsx` | 1 |
| `src/app/onboarding/page.tsx` | 1 |
| `src/app/signup/page.tsx` | 6 |

## Routes où des couleurs HEX sont présentes

| Route | Couleurs repérées | Qualification à faire |
|---|---|---|
| `src/app/(app)/bibliotheque-documents/page.tsx` | 8 valeurs distinctes | Distinguer interface et aperçus de documents |
| `src/app/(app)/clients/[id]/page.tsx` | 2 valeurs | Vérifier fonds et bordures d'interface |
| `src/app/(app)/modeles-documents/page.tsx` | 2 valeurs | Préserver la personnalisation de la charte documentaire si elle est fonctionnelle |
| `src/app/(app)/orbit/magnibox/agenda/page.tsx` | 1 valeur | Vérifier la bordure de l'agenda |
| `src/app/(app)/orbit/time/page.tsx` | 1 valeur | Vérifier la bordure de la page de temps |
| `src/app/(app)/paie/parametres/page.tsx` | 2 valeurs | Migrer vers les tokens de statut si ce sont des états |
| `src/app/(app)/parametres/page.tsx` | 4 valeurs | Vérifier les ancres de marque et les couleurs de prévisualisation |
| `src/app/espace-personnel/page.tsx` | 1 valeur | Vérifier le fond de surface |

## Priorisation des lots route par route

1. **Surfaces partagées et navigation** : thème, sidebar, topbar, panneaux, cartes, champs, tableaux, modales et états.
2. **Gestion commerciale** : clients, prospects, devis, commandes, factures, services, réservations.
3. **Finance et comptabilité** : trésorerie, paiements, dettes, emprunts, immobilisations, exercices, fiscalité et états financiers.
4. **Stocks et achats** : articles, approvisionnements, inventaires et mouvements.
5. **RH et paie** : utilisateurs, commissions, paie, paramètres et bulletins.
6. **Orbit et MAGNIBOX** : agenda, temps, actions, tâches, domaines, courrier et administration.
7. **Espace personnel, identité, documents et administration**.
8. **Pages publiques et authentification** : accueil, login, signup, vérification, récupération et onboarding.

## Limites et prochaines vérifications

- Chaque page doit être rendue dans le navigateur en thème clair et sombre.
- Les états vide, chargement, erreur, succès, formulaires, modales et tableaux doivent être exercés.
- Les largeurs 360, 390, 430, 768, 1024, 1280, 1440 et 1920 px restent à valider.
- Les contrastes doivent être mesurés sur les éléments réellement rendus ; la conformité des tokens ne garantit pas celle des composants.
- Les styles en ligne dynamiques doivent être conservés quand ils expriment un état métier ou une donnée calculée.
- Les couleurs de charte documentaire, les graphiques et les statuts doivent être conservés dans leurs rôles respectifs, sans être assimilés à une palette concurrente de l'interface.

Aucune route, permission, donnée, action serveur, migration ou intégration n'a été modifiée par cet audit statique.

## Corrections de routes effectuées sur la branche de thème

- `clients/[id]` : bordures de sections basculées vers `--mg-border-default`.
- `orbit/magnibox/agenda` et `orbit/time` : bordures de cellules basculées vers `--mg-border-default`.
- `paie/parametres` : retours de statut basculés vers les couleurs fonctionnelles succès/erreur.
- `espace-personnel` : fond de l'avatar/du logo de secours basculé vers `--mg-bg-surface-subtle`.
- `parametres` et `modeles-documents` : valeurs par défaut de charte documentaire alignées sur les ancres officielles bleu et violet ; les valeurs déjà enregistrées par les organisations restent prioritaires.
- `orbit/magnibox/magnibox.css` : palette de navigation et de cartes migrée vers les tokens ; aucune valeur HEX ne subsiste dans cette feuille.

Les littéraux conservés dans `bibliotheque-documents` servent à représenter une feuille imprimée et des lignes d'aperçu ; ils ne constituent pas la palette de l'interface. Les couleurs de marque dans les sélecteurs de charte sont des valeurs de données destinées aux documents, et non des couleurs CSS de composants.


## Répartition des 93 routes par domaine Next.js

| Domaine | Routes |
|---|---:|
| Orbit et MAGNIBOX | 18 |
| Pages publiques et authentification | 12 |
| Emprunts | 5 |
| Paie | 4 |
| Clients | 3 |
| Devis | 3 |
| Factures | 3 |
| Notifications | 3 |
| Prospects | 3 |
| Fiscalité sociale | 2 |
| Modèles de documents | 2 |
| Trésorerie | 2 |
| Autres modules métier à route unique | 33 |
| **Total** | **93** |

Les 81 routes restantes après les 12 routes publiques/authentification appartiennent au groupe authentifié `(app)`. La répartition ci-dessus est fondée sur le premier segment de route Next.js ; elle ne remplace pas le regroupement fonctionnel détaillé dans le catalogue de modules.
