# Architecture cible — moteur documentaire MAGNISA

**Statut :** proposition technique pour revue, non encore implémentée.  
**Référence :** cahier des charges fonctionnel MAGNISA consolidé.

## 1. Principes non négociables

1. Un seul moteur de rendu partagé, mais des règles métier propres à chaque type de document.
2. Isolation multi-tenant à tous les niveaux : données, configuration, fichiers, numérotation, permissions et traitements.
3. Les paramètres fiscaux sont globaux à une organisation, jamais globaux à toute la plateforme.
4. Le serveur est l'autorité pour les calculs, transitions définitives, numéros et validations.
5. Un document confirmé conserve un instantané immuable de ses données et paramètres de rendu nécessaires à sa reproduction.
6. L'aperçu, le PDF, l'impression et la pièce jointe éventuelle utilisent le même modèle de document et les mêmes données normalisées.
7. Aucun générateur ou chemin historique n'est supprimé avant l'inventaire de ses consommateurs et une migration vérifiée.

## 2. Couches proposées

### A. Interface métier
- Pages de listes et filtres.
- Modales de création/édition pour les parcours validés.
- Formulaire et aperçu côte à côte sur grand écran ; adaptation mobile.
- États explicites : chargement, brouillon enregistré, confirmation, erreur.
- Contrôles de permissions pour l'expérience utilisateur, sans les considérer comme une sécurité suffisante.

### B. Services applicatifs
- Services métier par domaine : facture, devis, paie, achat, stock, comptabilité, etc.
- Validation des entrées, droits, organisation active et transitions autorisées.
- Idempotence pour création/confirmation et opérations ayant des effets métier.
- Contrats de données typés et versionnés entre UI, API et base.

### C. Configuration d'organisation
Un enregistrement fiscal par organisation, avec au minimum :
- `price_entry_mode` : `HT` ou `TTC` ;
- `amount_display_mode` : `HT`, `TTC` ou `HT_TTC` ;
- régime et applicabilité des taxes ;
- définitions de taxes/taux, taux par défaut et règles d'exonération ;
- devise et règles d'arrondi, selon le périmètre réellement pris en charge ;
- version, auteur et date de modification.

Les noms ci-dessus sont des noms conceptuels à adapter au schéma existant après l'audit ; ils ne sont pas une instruction de créer immédiatement ces colonnes.

### D. Domaine documentaire commun
Un contrat normalisé de document fournit :
- type et version du document ;
- organisation propriétaire ;
- référence et dates ;
- émetteur, destinataire et adresses figées ;
- lignes, quantités, unités, remises ;
- sous-totaux, taxes, total, devise et arrondis ;
- mentions légales et textes de pied de page ;
- ressources (logo, signature, images) autorisées ;
- snapshot fiscal et snapshot d'apparence ;
- état métier et historique des événements.

Les données propres à chaque document restent dans son domaine métier. Le contrat commun ne doit pas effacer les différences entre facture, devis, bulletin de paie ou état comptable.

### E. Adaptateurs et moteur de rendu
- Un adaptateur par type transforme les données métier en modèle documentaire normalisé.
- Un moteur de rendu commun produit le HTML/aperçu et le PDF depuis le même modèle.
- Le rendu impression reprend le même contenu sans chrome de l'application.
- L'e-mail, lorsqu'il existe, joint le PDF généré depuis le même instantané.
- Les modèles sont versionnés ; un document confirmé conserve la version qui a servi à sa production.

### F. Stockage et sécurité
- Stockage privé pour les documents confidentiels.
- Vérification organisation + permission avant lecture ou génération.
- URL signées de durée limitée lorsque nécessaire.
- Vérification du type MIME, taille et intégrité du fichier.
- Pas de confiance dans un identifiant fourni par le navigateur sans vérifier son appartenance au tenant.

## 3. Flux de création et confirmation

1. L'interface envoie une commande de brouillon.
2. Le serveur vérifie session, organisation, permissions, références et données.
3. Le serveur calcule/valide les montants selon le mode HT/TTC de l'organisation.
4. Le brouillon est sauvegardé sans déclencher les effets réservés au document définitif.
5. L'aperçu utilise les données normalisées renvoyées par le serveur.
6. À la confirmation, le serveur revalide les données et les droits.
7. Le serveur attribue le numéro définitif selon la règle du type de document, crée le snapshot fiscal et d'apparence, puis déclenche les effets métier dans une transaction ou un processus idempotent adapté.
8. Le document confirmé peut être reproduit depuis son snapshot sans dépendre des paramètres actuels.

Le flux doit être adapté aux documents qui n'ont pas de confirmation de type facture. Il ne faut pas imposer un cycle artificiel à chaque objet.

## 4. Contrat fiscal

### Saisie
- Un seul mode HT ou TTC par organisation.
- Pas de bascule locale par document ou utilisateur.
- Les conversions HT/TTC sont déterministes, arrondies selon une règle définie et recalculées côté serveur.

### Affichage
- HT uniquement, TTC uniquement ou HT + TTC, selon le paramètre d'organisation.
- Le choix d'affichage ne change pas la base de calcul.
- Les listes et documents concernés suivent la même règle.

### Snapshot
À la confirmation, conserver les données fiscales nécessaires à la reproduction exacte : base, taux, montant, exonération, libellés, devise, précision, règle d'arrondi et version de configuration. Les changements ultérieurs ne réécrivent pas les documents confirmés.

## 5. Fiabilité du rendu

Chaque génération doit vérifier :
- réponse HTTP réussie ;
- MIME PDF attendu ;
- fichier non vide et structure PDF lisible ;
- ressources chargées et autorisées ;
- pagination et tableaux multipages ;
- absence de débordement de texte ;
- cohérence de contenu entre aperçu, PDF, impression et pièce jointe ;
- erreurs journalisées avec identifiant de corrélation sans fuite de données sensibles.

## 6. Conversion des montants en lettres

Le formatage doit être une fonction partagée et testée par langue/devise :
- facture : « Arrêtée à la somme de : **[montant en lettres] [unité monétaire en lettres].** »
- bulletin : « Arrêté à la somme de : **[net à payer en lettres] [unité monétaire en lettres].** »

Le texte introductif reste normal ; montant et unité monétaire sont en gras. La conversion respecte les décimales, la devise et les règles d'arrondi. La même chaîne est utilisée dans aperçu, PDF et impression.

## 7. Stratégie de migration

1. Inventorier les schémas, RPC, composants, routes et générateurs actuels.
2. Réconcilier les migrations avant toute nouvelle migration.
3. Écrire des tests de caractérisation sur le comportement actuel.
4. Définir les adaptateurs sans casser les contrats existants.
5. Introduire les nouveaux paramètres de façon additive et avec valeurs explicites par organisation.
6. Migrer/initialiser les organisations par script contrôlé et auditable.
7. Faire coexister temporairement ancien et nouveau rendu si nécessaire, avec comparaison.
8. Basculer progressivement par type de document.
9. Retirer l'ancien chemin uniquement après preuve d'absence de consommateurs et validation de non-régression.

## 8. Matrice minimale de tests

- Deux organisations avec modes fiscaux différents : aucune fuite ni contamination.
- Saisie HT et saisie TTC avec taxes multiples, exonération et arrondis.
- Changement des paramètres après confirmation : document historique inchangé.
- Brouillon modifié puis confirmé ; double clic de confirmation idempotent.
- Permissions lecture/création/confirmation/annulation/téléchargement.
- Aperçu, PDF, impression et pièce jointe : mêmes montants et mentions.
- Logo absent, inaccessible ou URL expirée.
- Documents longs, tableaux multipages et montants en lettres longs.
- Mobile/tablette/desktop et accessibilité clavier.
- Tests de non-régression sur les documents historiques.

## 9. Points à décider après audit, sans présumer de l'existant

- Liste exacte des types documentaires à intégrer.
- Modèle de données fiscal actuel à réutiliser ou faire évoluer.
- Moteur PDF à conserver comme moteur de référence.
- Règles de numérotation et moment d'attribution par type.
- Langues/devise et précision monétaire réellement prises en charge.
- Politique de conservation, rétention et accès aux fichiers.
- Modèle de versionnement des templates.

## 10. Critère de validation de l'architecture

L'architecture est validée lorsque chaque type de document existant possède un adaptateur et une règle métier documentés, que le rendu partagé est démontré par tests, que les paramètres sont isolés par organisation, et que la stratégie de migration est réconciliée avec le schéma et le registre Supabase réels.
