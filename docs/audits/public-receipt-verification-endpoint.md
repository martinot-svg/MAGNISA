# Vérification publique des reçus — sécurité et périmètre

La route `GET /api/receipts/verify/:token` valide un jeton de partage existant en calculant son SHA-256 puis en appelant le résolveur public limité aux jetons actifs, non révoqués, non expirés et associés à un paiement confirmé ou rapproché.

La réponse valide est volontairement limitée au numéro du reçu, à la date d'émission, au montant exact sous forme de chaîne décimale, à la devise et au nom de l'entreprise. Elle n'inclut ni identité du client/remettant, ni CIN, ni facture, ni identifiants de paiement/organisation/reçu. La chaîne décimale évite toute perte de précision JavaScript sur les montants PostgreSQL `numeric`.

Les jetons inconnus, expirés, révoqués ou associés à un paiement qui n'est pas confirmé/rapproché ont une réponse 404 uniforme. Les réponses ne sont pas mises en cache et sont exclues de l'indexation.

## Limitation de débit distribuée

La protection applicative utilise une limite partagée dans PostgreSQL, plutôt qu'un compteur mémoire local dépendant de l'instance.

- 30 requêtes par adresse IP et par fenêtre fixe de 60 secondes.
- Les appels invalides sont eux aussi comptabilisés avant la validation du format du jeton.
- Le serveur utilise l'adresse client transmise par Vercel via `x-forwarded-for` (ou `x-real-ip`).
- L'adresse IP brute n'est jamais enregistrée : seule une empreinte HMAC-SHA-256, avec la clé service-role comme secret, est stockée.
- Le RPC de consommation est atomique via un UPSERT PostgreSQL et n'est exécutable que par `service_role`; la table privée n'est pas directement lisible.
- Une erreur du contrôle de limite échoue en mode fermé (503). Le dépassement renvoie 429 avec `Retry-After`.

Cette protection est distribuée entre les instances de l'application grâce à l'état PostgreSQL partagé ; elle ne remplace pas un WAF réseau ou une protection DDoS au niveau de la plateforme.

## Paiement admissible

La création d'un lien et sa résolution publique exigent toutes deux que le paiement soit dans l'état `confirmed` ou `reconciled`. Un paiement `pending_verification` ne doit jamais être présenté comme un reçu valide. Le contrôle est répété dans la route HTTP comme défense en profondeur.

Cette migration additive ne modifie aucun paiement, reçu ni mouvement de trésorerie existant.
