# Déploiement Magnibox

## Pré-requis
- Docker et Docker Compose
- Node.js 22 pour le développement local
- Un nom de domaine public et un serveur disposant d'une IP publique stable
- Un fournisseur mail ou une infrastructure SMTP/IMAP administrée
- DNS modifiable : MX, SPF, DKIM, DMARC, A/AAAA, PTR/rDNS
- TLS valide et secrets générés pour chaque environnement

## Démarrage local
1. `cp .env.example .env`
2. Définir `APP_SECRET`, `DOMAIN_VERIFICATION_SECRET` et `DATABASE_URL`.
3. `docker compose -f infra/docker-compose.yml up -d db`
4. `npm install`
5. `npx prisma migrate dev --name init`
6. `npm run dev`

L'application est disponible sur `http://localhost:3000`. L'endpoint `/api/health` vérifie la base.

## Courriel réel
Le transport SMTP est câblé via Nodemailer. Il faut configurer `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` avec les identifiants d'un serveur autorisé à envoyer pour le domaine. La récupération IMAP est disponible dans `src/server/imap.ts`, mais doit être raccordée à un worker sécurisé et à un mécanisme de stockage MIME avant activation.

Un serveur mail public exige une configuration opérationnelle de MX, SPF, DKIM, DMARC, TLS, PTR/rDNS, réputation IP, anti-abus, limites d'envoi et surveillance. Ne publiez pas un serveur SMTP sortant depuis un réseau résidentiel ou une IP sans reverse DNS.

## Provisionnement
Les créations de boîtes restent en état `PENDING` par défaut. Aucun compte réel n'est créé tant qu'un adaptateur d'administration du fournisseur mail n'est pas installé. Cette protection empêche l'interface de prétendre qu'une boîte existe alors que le serveur ne l'a pas créée.

## Domaines
L'API crée une demande de domaine et fournit un TXT de preuve. Une vérification DNS effective doit être ajoutée au worker d'administration avant de passer le domaine en `VERIFIED` puis `ACTIVE`. Le code ne vend ni n'enregistre des noms de domaine : cela nécessite un registrar partenaire et des identifiants contractuels.
