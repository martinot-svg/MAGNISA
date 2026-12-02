# Référentiel géographique mondial

MAGNISA fournit un catalogue géographique côté serveur, sans importer les villes dans Supabase. Les données de villes sont préparées pendant le build puis embarquées dans la sortie Next.js autonome.

## Sources et licences
- **GeoNames cities500** : lieux habités ayant une population supérieure à 500 habitants ou étant des sièges administratifs jusqu'au niveau PPLA4. Données sous licence **CC BY 4.0**, avec attribution GeoNames.
- **GeoNames admin1CodesASCII** : noms des subdivisions administratives de premier niveau, utilisés pour rattacher chaque ville à son pays et à sa région.
- **countrycitystatejson** (MIT) : catalogue complémentaire de pays, régions et villes, utilisé en repli pour les localités absentes du jeu cities500.
- **Catalogue national Madagascar** : conserve les codes régionaux MAGNISA et les communes/fokontany locaux déjà référencés.

Le service Open-Meteo n'est pas utilisé comme source de données de MAGNISA : ses conditions de données géographiques sont non commerciales et ne conviennent pas à l'usage SaaS commercial.

## Construction et fonctionnement
- `npm run build` prépare automatiquement les fichiers GeoNames depuis les téléchargements officiels.
- Le script `scripts/geo/prepare-geonames-cities.mjs` vérifie les sources, extrait les subdivisions et génère des fichiers JSON compressés par pays.
- Les régions sont proposées avec des identifiants administratifs GeoNames quand ils sont disponibles.
- Les villes sont recherchées dans le catalogue local en filtrant strictement par code ISO du pays et code de région.
- Les données sont embarquées dans la fonction API Next.js ; aucune table volumineuse ni aucun stockage supplémentaire Supabase n'est requis.
- Le catalogue MIT sert de complément quand une localité n'est pas présente dans GeoNames cities500.
- La saisie manuelle reste disponible si une ville ou une subdivision n'est pas proposée.

## Couverture et limites vérifiables
GeoNames cities500 est un catalogue mondial substantiel, mais son seuil de population signifie qu'il ne recense pas chaque petit village, hameau ou fokontany. MAGNISA ne doit donc pas annoncer une exhaustivité officielle de toutes les localités. Le catalogue national de Madagascar et la source MIT complètent cette couverture. La présence d'une suggestion ne constitue pas une preuve administrative de résidence.

## Maintenance
La génération est reproductible à partir des fichiers officiels GeoNames. Chaque build enregistre la date de génération, le nombre de pays et le nombre de lieux dans `src/lib/geo/geonames/manifest.json`. Les données ne sont pas stockées dans Supabase Free. Toute mise à jour doit conserver l'attribution GeoNames et vérifier les licences et la structure des sources.

## Corrections administratives vérifiées

Certains enregistrements GeoNames conservent des codes admin1 historiques qui ne figurent plus dans le référentiel courant. Le générateur applique uniquement des correspondances ponctuelles documentées par identifiant GeoNames, lorsque la subdivision actuelle et l'appartenance de la localité sont vérifiées par une source administrative ou territoriale. Le code source d'origine, le code corrigé et l'URL de preuve sont conservés dans chaque enregistrement et dans le rapport d'audit. Une correspondance non vérifiée reste non résolue : aucun rattachement n'est déduit du seul nom d'une localité.
