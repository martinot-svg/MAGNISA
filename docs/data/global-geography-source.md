# Référentiel géographique mondial

MAGNISA utilise un référentiel mondial à plusieurs sources, interrogé exclusivement côté serveur.

## Sources
- **countrycitystatejson** (MIT) : pays, subdivisions administratives et villes embarquées.
- **Open-Meteo Geocoding API** : gazetteer mondial basé sur GeoNames, utilisé pour compléter les lieux habités.
- **Catalogue national Madagascar** (madagascar-localities.json, source MIT) : communes et fokontany avec leurs rattachements administratifs.

## Fonctionnement
- Les pays sont identifiés par leur code ISO 3166-1 alpha-2.
- Les régions, provinces et États sont proposés via le catalogue embarqué quand il est disponible.
- Les villes sont recherchées dans le catalogue embarqué et dans le gazetteer mondial.
- Les résultats externes sont filtrés par pays et subdivision administrative de premier niveau.
- Madagascar conserve ses références locales stables et complète les villes par le gazetteer mondial, avec filtre sur le code régional et le nom de région.
- Les recherches sont mises en cache côté serveur. Aucun résultat d'un autre pays ou d'une autre région ne doit être proposé comme solution de repli.

## Couverture et limites
Ce dispositif vise une couverture mondiale étendue, et non une exhaustivité officielle de chaque hameau, village ou commune. Les sources ont des niveaux de couverture variables selon les pays. Les suggestions mondiales sont indicatives ; elles ne constituent pas une preuve administrative de résidence. Les utilisateurs peuvent conserver une localité saisie manuellement, sans afficher de message technique sur les lacunes internes des catalogues.

## Périmètre d'intégration
Le point d'entrée de l'inscription utilise les API géographiques. Le profil utilisateur et les formulaires métiers doivent réutiliser ces mêmes API et les mêmes règles de filtrage avant d'être considérés comme intégrés. Tout formulaire contenant une adresse doit être inventorié et couvert par les tests transversaux.

## Maintenance
Avant chaque actualisation, contrôler les licences, l'attribution, la disponibilité des sources et les changements de structure. Ne pas importer de volumineux catalogues dans Supabase Free : conserver les sources en lecture côté serveur et utiliser le cache.
