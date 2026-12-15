# Protection de la branche principale MAGNISA

## État constaté

Au dernier contrôle, aucun ruleset GitHub n'était retourné pour le dépôt MAGNISA. La lecture de l'API de protection de branche était refusée au connecteur ; l'état effectif doit donc être confirmé dans les paramètres du dépôt par un administrateur.

Ce document ne modifie pas les paramètres GitHub.

## Configuration requise pour `main`

Créer un ruleset de dépôt ciblant la branche par défaut `main`, avec les contrôles suivants :

- Interdire la suppression de la branche.
- Interdire les force-push.
- Exiger une Pull Request pour toute modification.
- Exiger les contrôles CI pertinents avant fusion.
- Bloquer la fusion si les tests, le build, l'analyse de sécurité ou le replay Supabase échouent.
- Ne pas autoriser de contournement administrateur permanent.
- Exiger une approbation indépendante dès qu'un second mainteneur est disponible.

## Contrôles à rendre obligatoires

Les noms exacts des status checks doivent être sélectionnés dans GitHub après qu'ils ont été publiés par les workflows du dépôt. Inclure au minimum :

- CI applicative (tests, lint/typecheck et build).
- Supabase migration replay.
- Contrat de schéma et tests SQL.
- Contrôle de l'historique et de l'allowlist des migrations de production.
- Contrôle Vercel de déploiement Preview, lorsqu'il est disponible comme status check.

## Procédure d'activation

1. Ouvrir les paramètres du dépôt GitHub.
2. Créer un ruleset ciblant `main`.
3. Configurer les règles ci-dessus.
4. Sélectionner les status checks réellement publiés par les workflows.
5. Enregistrer, puis relire le ruleset et vérifier qu'il s'applique à `main`.
6. Effectuer une Pull Request de test et vérifier que les contrôles bloquent bien une fusion en cas d'échec.

## Critère de clôture SEC-018

SEC-018 ne sera clôturé qu'après lecture positive du ruleset actif et preuve que les contrôles requis sont bloquants. Un document ou un workflow CI seul ne constitue pas une protection de branche.
