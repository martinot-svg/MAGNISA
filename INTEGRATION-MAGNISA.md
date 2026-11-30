# Intégration Magnibox dans Magnisa

## Principe
Magnibox est livré comme service autonome, avec une frontière d'intégration explicite. Il ne crée pas un deuxième système d'identité pour Magnisa. Le résolveur actuel `src/server/tenant.ts` est un adaptateur de développement et doit être remplacé par un appel serveur à la session Magnisa.

## Contrat à implémenter côté Magnisa
Créer un adaptateur serveur qui retourne uniquement après vérification de la session :
- `organizationId` : identifiant interne stable de l'organisation active ;
- `actorId` : identifiant stable de l'utilisateur connecté ;
- les autorisations : `mail.read`, `mail.send`, `mailbox.manage`, `domain.manage`.

Ne jamais accepter `organizationId`, `actorId` ou les rôles envoyés librement par le navigateur. Les appels aux API Magnibox doivent passer par le serveur Magnisa ou un reverse proxy authentifié qui supprime les en-têtes entrants et injecte les valeurs vérifiées.

## Mapping
- `Organization.externalId` conserve l'identifiant organisation Magnisa.
- `Mailbox.ownerExternalId` référence un utilisateur Magnisa.
- Les permissions détaillées et les boîtes partagées doivent être raccordées au moteur ACL Magnisa avant ouverture multi-utilisateur.

## Étapes d'intégration
1. Ajouter le dossier comme workspace/package ou service séparé.
2. Raccorder le résolveur tenant à la session Magnisa.
3. Mapper les permissions Magnisa sur les opérations Magnibox.
4. Déployer PostgreSQL et les services mail avec secrets séparés.
5. Ajouter les routes de navigation Magnibox dans Magnisa.
6. Exécuter les tests d'isolation multi-tenant avant activation.
