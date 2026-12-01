# Référentiel géographique international

Le formulaire d'inscription combine deux sources côté serveur pour les pays autres que Madagascar :

- **countrycitystatejson** (`26.11.1001`) pour les subdivisions administratives et villes embarquées.
  - Dépôt : https://github.com/khkwan0/countryCityStateJson
  - Paquet : https://www.npmjs.com/package/countrycitystatejson
  - Licence du paquet : MIT
- **Open-Meteo Geocoding API**, dont le gazetteer mondial s'appuie sur GeoNames, pour compléter les villes absentes du catalogue embarqué.
  - API : https://geocoding-api.open-meteo.com/v1/search
  - Documentation : https://open-meteo.com/en/docs/geocoding-api

Les deux sources sont interrogées côté serveur via l'API interne `/api/geography`. Toute suggestion internationale doit correspondre simultanément au code ISO du pays choisi et au nom de la subdivision administrative sélectionnée (`admin1`). Les résultats d'un autre pays ou d'une autre région ne sont jamais proposés. Les requêtes externes sont mises en cache côté serveur.

Madagascar conserve son référentiel local existant afin de préserver les identifiants régionaux et la validation stricte des communes/fokontany.

## Couverture et limites

Le référentiel vise une couverture internationale étendue des villes et lieux habités, mais aucun catalogue public unique ne garantit une liste exhaustive et officielle de toutes les communes, villages et subdivisions de chaque pays. La couverture et les noms de subdivisions peuvent varier selon les sources. MAGNISA ne doit jamais compléter une liste vide par des résultats non filtrés ou inventés.

Les suggestions internationales sont des données géographiques indicatives, pas une preuve officielle de résidence. Les données de Madagascar restent validées avec les références locales connues.

## Mise à jour

Avant toute mise à jour, vérifier la disponibilité, les conditions d'utilisation et les exigences d'attribution des sources, ainsi que les changements de couverture et la compatibilité de l'API. Ajouter des corrections locales documentées lorsqu'elles sont nécessaires à la validation métier.
