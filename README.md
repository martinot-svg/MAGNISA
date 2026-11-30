# Magnibox — Production Integration Kit

Module de messagerie professionnelle autonome destiné à être intégré dans Magnisa.

## Contenu
- Application Next.js responsive
- Schéma PostgreSQL/Prisma multi-organisation
- API de domaines, boîtes, messages et envoi SMTP
- Connecteurs SMTP (Nodemailer) et IMAP (ImapFlow)
- Journal d'audit
- Dockerfile et Compose PostgreSQL
- Contrat d'intégration à l'authentification Magnisa

## Statut honnête
Ce dépôt est une base applicative exécutable et extensible, pas un service mail public prêt à accepter du trafic Internet sans configuration. L'envoi SMTP fonctionne après configuration d'un compte SMTP réel. La réception, le provisionnement de boîtes, la validation DNS, le registrar, les pièces jointes, les boîtes partagées et l'authentification Magnisa nécessitent les adaptateurs décrits dans `docs/`. Les boîtes ne sont pas déclarées actives automatiquement.

## Installation
Voir `docs/DEPLOYMENT.md`, puis `docs/INTEGRATION-MAGNISA.md`.
