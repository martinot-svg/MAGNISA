# MAGNISA — protocole de validation mobile sur appareils physiques

**Statut : à exécuter sur appareils réels.** Les tests responsive CI et l'émulation navigateur ne valent pas certification physique.

## Matrice minimale

| Plateforme | Appareil réel | Navigateur | Statut |
|---|---|---|---|
| Android | Téléphone Android récent et téléphone d'entrée de gamme | Chrome stable | À effectuer |
| iOS | iPhone pris en charge | Safari | À effectuer |

Consigner pour chaque appareil : modèle, version OS, navigateur/version, largeur/hauteur CSS, réseau utilisé et date du test.

## Parcours à exécuter

1. Connexion, sélection d'organisation, ouverture du Dashboard.
2. Vérifier que les panneaux commerciaux, financiers, trésorerie et engagements s'affichent indépendamment.
3. Ouvrir Comptabilité : balance PCG, contrôles, rapprochements, grand livre et journal ; naviguer entre plusieurs pages.
4. Ouvrir Mouvements de stock : disponibilité, réservations, mouvements, livraisons, réceptions, retours, transferts, ajustements et événements comptables.
5. Naviguer vers les pages suivantes/précédentes de chaque liste ; vérifier que les filtres d'organisation et les autres paramètres de page sont conservés.
6. Pour un document de livraison/réception avec plusieurs lignes, vérifier que toutes les lignes du document restent affichées.
7. Pour une ligne déjà partiellement retournée, vérifier que le reliquat proposé correspond à la quantité livrée/reçue moins tous les retours validés ; vérifier qu'un retour non validé ne diminue pas le reliquat.
8. Ouvrir/fermer les formulaires, changer d'onglet ou de module, revenir en arrière ; vérifier la préservation des saisies et les avertissements de perte réelle.
9. Tester le défilement vertical/horizontal, tableaux larges, menus, modales, boutons, focus clavier et tailles de zones tactiles.
10. Répéter sur réseau mobile moyen et réseau ralenti ; vérifier les états de chargement, erreurs et reprises.

## Mesures

Après application autorisée de la migration Web Vitals et réception de données réelles, relever par appareil et groupe de routes : LCP, INP, CLS, p50, p75, p95, taille d'écran et type de navigation. Ne pas remplacer des mesures absentes par des estimations ou des valeurs CI.

## Critères d'acceptation

- Aucun débordement horizontal non prévu.
- Aucun contrôle essentiel masqué ou inaccessible.
- Aucune perte de saisie sans avertissement.
- Aucun mélange de données entre organisations.
- Aucune ligne de retour/livraison/réception manquante sur les documents consultés.
- Reliquats de retour identiques aux calculs serveur.
- Navigation entre pages stable et sans doublons/pertes.
- LCP p75 ≤ 2,5 s, INP p75 ≤ 200 ms, CLS p75 ≤ 0,1 lorsque l'échantillon de mesures est suffisant.

Chaque échec doit être consigné avec appareil, écran, étapes de reproduction, capture, métrique et résultat attendu/réel.
