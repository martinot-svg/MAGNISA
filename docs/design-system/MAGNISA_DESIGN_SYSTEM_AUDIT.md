# Audit de conformité — MAGNISA Design System

> **Document historique supersédé le 16 décembre 2026.** Les constats ci-dessous décrivent l'état du dépôt au 4 décembre 2026 et ne doivent plus être utilisés comme photographie actuelle.

Depuis ce diagnostic :
- les tokens sont présents dans `src/app/magnisa.tokens.css` ;
- le layout racine les charge avant les couches globales et composants ;
- les tests `tests/ui/neumorphism-design.test.ts` contrôlent les tokens, les thèmes clair/sombre, des couples de contraste, la navigation et des règles d'accessibilité.

Le constat historique « tokens canoniques absents du dépôt » est donc obsolète.

## Référence actuelle

Consulter le rapport daté :

- `docs/audits/DS-MOB-OBS-audit-20261216.md`

Ce rapport distingue les contrôles statiques existants, la couverture responsive automatisée, les limites des tests émulés et les lacunes de mesure de performance terrain.

## Limites

La présence de tokens et la réussite de tests CSS ne certifient pas à elles seules la conformité WCAG 2.2 AA de chaque écran. Une validation complète doit inclure les composants réels, les états interactifs, le zoom, les lecteurs d'écran, les thèmes clair/sombre et les appareils physiques.

Aucun pourcentage de conformité ne doit être annoncé sans couverture mesurée et preuves reproductibles.
