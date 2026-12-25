# Vérification publique des reçus — périmètre de l'endpoint

La route `GET /api/receipts/verify/:token` valide un jeton de partage existant en calculant son SHA-256 puis en appelant le résolveur public déjà limité aux jetons actifs, non révoqués, non expirés et aux paiements non annulés.

La réponse valide est volontairement limitée au numéro du reçu, à la date d'émission, au montant, à la devise et au nom de l'entreprise. Elle n'inclut ni identité du client/remettant, ni CIN, ni facture, ni identifiants de paiement/organisation/reçu.

Les jetons inconnus, expirés, révoqués ou associés à un paiement annulé ont une réponse 404 uniforme. Les réponses ne sont pas mises en cache et sont exclues de l'indexation.

Limite opérationnelle à traiter avant activation publique à grande échelle : ajouter une limitation de débit distribuée au niveau de la plateforme/edge (non implémentée par un compteur mémoire local, qui serait inefficace sur plusieurs instances). La sécurité actuelle repose également sur des jetons aléatoires à forte entropie, stockés uniquement sous forme de hash SHA-256.

Cette route de vérification ne remplace pas le PDF partagé existant et n'en modifie pas le contenu.
