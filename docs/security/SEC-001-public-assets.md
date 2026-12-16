# SEC-001 — Gestion sécurisée des médias publics

Le bucket `public-assets` reste public en lecture pour la diffusion des médias du site.
Les écritures anonymes sont interdites. Aucun client navigateur ne reçoit de clé service-role.

## Mise à jour de la vidéo héro

Depuis un poste opérateur autorisé, définir temporairement `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans l'environnement (ne jamais les committer, les afficher ou les transmettre au navigateur), puis exécuter :

```sh
node scripts/admin/upload-public-hero-video.mjs /chemin/local/video.mp4
```

Le script :
- n'accepte qu'un fichier MP4 (signature `ftyp`) ;
- limite le fichier à 100 Mio ;
- écrit uniquement dans `landing/magnisa-hero.mp4` ;
- utilise la clé service-role côté opérateur uniquement.

Le script ne doit pas être exposé comme endpoint HTTP. La clé doit être retirée de l'environnement après l'opération. Toute autre ressource publique nécessite une procédure dédiée et une politique de type MIME adaptée.
