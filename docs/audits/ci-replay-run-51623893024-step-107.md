# Audit CI — run 51623893024, étape 107

Date : 2026-12-24  
Dépôt : `martinot-svg/MAGNISA`  
Commit audité : `f20abc6d6a4c504138a143b95d0174f93004dd71`  
Workflow : `Supabase migration replay`  
Job : `replay` (job ID `159566237152`)

## Résultat exécutif

Le rejeu complet des migrations sur une base locale PostgreSQL 17 est **réussi**. Les contrôles SQL 1 à 106 ont réussi. L'échec du job est provoqué par le test navigateur MAGNIBOX de l'étape 107, pas par une instruction SQL ni par le schéma de la base.

Étape en échec :

`Verify MAGNIBOX browser workflows between authenticated collaborators`

Script :

`scripts/ci/magnibox-internal-ui-smoke.mjs`

## Preuve extraite des logs

Le script s'arrête lors de la création d'un dossier personnel. Le journal rapporte :

- route : `/orbit/magnibox/messagerie` ;
- formulaire HTML : `method="post"` ;
- champ `name` vide au moment du contrôle ;
- `form.checkValidity() === false` ;
- aucune requête Server Action observée dans les 15 secondes ;
- exception à la ligne 297 du script.

Le formulaire applicatif contient un champ obligatoire `input[name="name"]` et une Server Action `createInternalFolder`. Celle-ci refuse explicitement un nom vide. Le comportement observé correspond donc à une soumission bloquée par la validation native HTML avant l'exécution de la Server Action.

## Cause technique et portée

La panne est dans le scénario Playwright / sélection du champ après plusieurs transitions et rechargements de la page. Le test utilisait une recherche de textbox au niveau global de la page, puis soumettait le formulaire trouvé via le bouton. Cette dissociation pouvait faire travailler le test sur un élément différent ou un rendu transitoire.

Aucune preuve ne montre une défaillance de la Server Action, de RLS, d'une migration ou de PostgreSQL dans cet incident : la requête n'a jamais été envoyée.

## Étapes adjacentes

- Étapes 1 à 106 : succès.
- Étape 107 : échec décrit ci-dessus.
- Étapes 108 à 110 : ignorées, car elles dépendent de la réussite de l'étape 107.
- Étapes 111 à 123 : plusieurs tests UI et opérations de nettoyage se sont exécutés ; les étapes 111 à 119 et 120 à 123 sont rapportées réussies.

## Correction proposée dans la PR #669

Le test cible désormais `input[name="name"]` à l'intérieur du formulaire qui contient le bouton exact `Créer un dossier`. Il attend la visibilité du champ, le remplit, puis vérifie immédiatement :

1. que la valeur réellement saisie correspond au nom attendu ;
2. que `form.checkValidity()` retourne `true`.

Si ces préconditions échouent, le test s'arrête avec un diagnostic explicite avant toute tentative d'envoi. La surveillance de la requête Server Action et de sa réponse HTTP reste en place.

## Validation et limites

PR de correction : https://github.com/martinot-svg/MAGNISA/pull/669

À la rédaction de cet audit, les workflows CI de la PR sont en cours. La correction ne sera déclarée validée qu'après réussite de l'étape 107 et exécution des étapes dépendantes 108 à 110.

Aucune migration, écriture de données, fusion ou opération de déploiement en production n'a été exécutée dans le cadre de cet audit.
