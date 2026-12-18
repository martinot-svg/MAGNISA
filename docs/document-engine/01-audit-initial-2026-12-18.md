# Audit initial — système documentaire MAGNISA

**Date :** 18 décembre 2026  
**Branche d'audit :** `docs/document-engine-audit-architecture-20261218`  
**Commit de référence :** `b582020d83abf6f20ec73339976d681eac8cf2de`  
**Projet Supabase examiné :** `pmlzirobpdlzsrvtkvir`

> Ce document est un état d'audit initial basé sur l'arbre GitHub, les fichiers source ciblés, le registre de migrations et les contrôles Supabase consultés à la date indiquée. Il ne remplace pas une revue exhaustive de chaque route, fonction SQL, politique, rôle et scénario utilisateur. Les alertes automatiques sont des pistes de vérification, pas des preuves automatiques de vulnérabilité.

## 1. Périmètre inspecté

- Arbre du dépôt GitHub : 1 377 fichiers recensés.
- Sources examinées : composants de création facture/devis, panneaux commerciaux, suivi de facture, boîte de dialogue, bibliothèques de formatage et de génération PDF, configuration de thème documentaire, route PDF API et configuration des dépendances.
- Base Supabase : inventaire des tables, registre de migrations, fonctions documentaires, triggers documentaires, politiques RLS et advisors sécurité/performance/santé.
- Workflows GitHub du commit de référence.

## 2. Constatations fonctionnelles documentaires

### 2.1 Factures et devis

Les modules et composants de création facture/devis existent déjà. Les composants de formulaires modaux sont présents dans le code inspecté. Le parcours cible reste à vérifier dans le navigateur authentifié, notamment :
- ouverture depuis la liste avec la bonne modale ;
- composition à gauche et aperçu réel à droite ;
- recalcul instantané sans divergence avec le serveur ;
- conservation des saisies en cas d'échec ;
- protection contre les doubles soumissions ;
- fermeture et actualisation après succès.

La présence de composants modaux ne prouve pas que tous ces critères sont satisfaits.

### 2.2 Rendu et PDF

Le dépôt contient déjà des bibliothèques et routes de génération PDF, des composants de document et une configuration de thème. Il faut cartographier précisément chaque chemin d'aperçu, téléchargement, impression et pièce jointe, puis déterminer s'ils utilisent une source de rendu commune. Aucune suppression de moteur ou route ne doit être faite avant d'avoir établi ses consommateurs.

### 2.3 Montants en lettres

Une fonction de conversion en lettres existe. La conformité reste à corriger/vérifier sur les points suivants :
- formulation exacte pour facture et bulletin de paie ;
- net à payer pour le bulletin de paie ;
- devise et unité monétaire écrites en toutes lettres ;
- montant et unité monétaire en gras, texte introductif en style normal ;
- cohérence entre aperçu, PDF et impression ;
- gestion des décimales, devises et arrondis.

### 2.4 Fiscalité

La base comporte déjà des paramètres fiscaux et un taux par défaut observé à 20 %, ainsi que des paramètres de présentation de documents. Cela ne prouve pas que le modèle validé (un mode de saisie unique HT/TTC et un mode d'affichage HT/TTC distincts, propres à chaque organisation) soit déjà implémenté. Les usages du taux par défaut doivent être tracés avant toute évolution afin de ne pas modifier des calculs existants ni supposer un taux légal universel.

## 3. Constatations Supabase

Les contrôles réalisés ont retourné les alertes suivantes :

| Contrôle | Résultat | Interprétation |
|---|---:|---|
| Tables publiques avec RLS activé | 177 | État de couverture observé, à confirmer table par table |
| Tables publiques avec RLS activé sans politique | 18 | Examiner l'intention, l'accès réel et les rôles |
| Fonctions SECURITY DEFINER exécutables par authenticated | 164 | Revue individuelle obligatoire ; l'accès peut être intentionnel ou trop large |
| Clés étrangères sans index couvrant | 273 | Mesurer l'impact et vérifier les index équivalents/composites |
| Index signalés inutilisés | 46 | Ne pas supprimer sur la seule base de cette alerte |
| Protection des mots de passe compromis désactivée | 1 | Paramètre Auth à examiner avec l'administrateur |
| Tables privées RLS activé sans politique signalées par advisor | 29 au total dans le contrôle RLS no-policy | Plusieurs peuvent être intentionnellement réservées au service ; vérifier les grants et chemins d'accès |

Les 18 tables publiques signalées sans politique incluent notamment `fiscal_rules`, `payroll_legal_documents`, `magnisa_reference_sequences`, `automation_jobs` et d'autres tables techniques. L'absence de politique n'est pas, à elle seule, la preuve d'une exposition : les privilèges SQL, rôles et chemins d'accès doivent aussi être contrôlés.

Les fonctions documentaires repérées incluent notamment `create_invoice_draft`, `create_quote_draft`, `issue_invoice`, `accept_quote`, `cancel_invoice`, `cancel_quote`, `convert_quote_to_invoice` et `capture_document_appearance`. Les triggers sur factures, devis, bulletins de paie et modèles documentaires incluent des mécanismes de snapshot et d'audit. Leur logique et leurs invariants doivent être préservés.

## 4. Écart du registre de migrations

L'inventaire initial compte 323 fichiers de migration SQL actifs dans le dépôt (après exclusion de répertoires d'archives et de sauvegardes) et 304 versions enregistrées par Supabase. Une comparaison littérale des préfixes de versions et des noms fait ressortir des différences dans les deux sens.

**Il ne faut pas conclure que 19 migrations sont simplement en attente.** Des versions ont pu être renumérotées ou appliquées sous une version différente. La prochaine tâche est une réconciliation manuelle et documentée :
1. comparer le contenu SQL de chaque fichier avec les migrations enregistrées ;
2. repérer les équivalences et renumérotations ;
3. distinguer migrations réellement non appliquées, migrations appliquées hors registre, doublons et migrations historiques ;
4. vérifier les effets déjà présents dans le schéma ;
5. proposer un plan correctif sans rejouer aveuglément les migrations.

Aucune migration de production n'a été appliquée dans le cadre de cet audit.

## 5. Workflows CI

Pour le commit de référence, les workflows suivants ont été observés en succès :
- MAGNISA CI : run 50292659202 ;
- Supabase migration replay : run 50292659468.

Ces succès concernent ce commit et ces workflows uniquement. Ils ne certifient pas les changements futurs ni les parcours authentifiés de production.

## 6. Risques et priorités

### P0 — avant toute migration ou modification de schéma
- Réconcilier les migrations dépôt/base.
- Vérifier les sauvegardes et la procédure de restauration.
- Identifier les tables fiscales/documents dont les règles sont déjà utilisées en production.
- Vérifier les fonctions SECURITY DEFINER touchant aux documents, paiements, paie et données tenant.

### P1 — avant de développer la configuration fiscale
- Cartographier les paramètres actuels par organisation.
- Tracer tous les usages de HT/TTC et de taux par défaut.
- Définir le snapshot fiscal immuable au moment de l'émission/confirmation.
- Vérifier les permissions et l'isolation tenant sur chaque RPC et route.

### P2 — avant généralisation du moteur documentaire
- Inventorier les générateurs et consommateurs PDF.
- Comparer aperçu, téléchargement, impression et e-mail.
- Établir une suite de documents de référence pour tests visuels et de contenu.
- Vérifier les logos, URL signées, pièces jointes et accès stockage.

## 7. Limites de cet audit

- Aucun parcours complet n'a été exécuté dans un compte utilisateur authentifié.
- Aucun document réel de production n'a été émis ou modifié.
- Aucune migration ni donnée métier n'a été modifiée.
- Les fonctions SQL n'ont pas toutes été lues individuellement.
- Les politiques RLS n'ont pas toutes fait l'objet d'un test d'accès croisé entre organisations.
- Les alertes advisor ne remplacent pas une analyse du code et des privilèges.

## 8. Conclusion

Le socle documentaire existe déjà dans MAGNISA, mais le modèle cible n'est pas démontré comme entièrement implémenté. La priorité immédiate est la réconciliation des migrations et l'analyse de sécurité des fonctions documentaires, puis la spécification des contrats du moteur partagé et de la configuration fiscale par organisation.
