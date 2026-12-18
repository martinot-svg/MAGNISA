# Analyse d'écart — configuration fiscale d'entreprise

**Date :** 18 décembre 2026  
**Périmètre :** configuration fiscale, devis, factures et prix des prestations.  
**Statut :** constats en lecture seule ; aucune migration ni donnée modifiée.

## 1. Schéma actuellement observé en production

| Objet | Champ | Valeur / comportement observé |
|---|---|---|
| `company_settings` | `vat_status` | Texte, défaut `A_VERIFIER` |
| `company_settings` | `vat_rate` | Numérique, défaut `20` |
| `services` | `tax_rate` | Numérique, défaut `0` |
| `services` | `unit_price` | Numérique, défaut `0` |
| `quote_lines` | `tax_rate` | Numérique, défaut `0` |
| `invoice_lines` | `tax_rate` | Numérique, défaut `0` |
| `order_lines` | `tax_rate` | Numérique, défaut `0` |
| `document_templates` | `configuration` | JSONB par organisation et type de document |

Le taux `20` est une valeur par défaut technique existante, pas une conclusion sur le taux légal applicable à toutes les entreprises. Le régime `A_VERIFIER` confirme qu'il ne faut pas traiter ce défaut comme une validation fiscale.

## 2. Comportement actuellement codé

### 2.1 Mode d'affichage

La recherche du symbole `amount_display_mode` dans le dépôt retourne une seule occurrence fonctionnelle dans `src/app/(app)/modeles-documents/page.tsx`. Le paramètre est enregistré dans la configuration de `document_templates`, donc par type de document (devis/facture), et non comme un paramètre fiscal central unique de l'entreprise.

Les valeurs acceptées actuellement sont :
- `ht` ;
- `ttc` ;
- `both` ;
- `none`.

La valeur `none` et la possibilité de choix indépendant par document ne correspondent pas à la cible validée. La cible est un seul paramètre d'organisation : HT uniquement, TTC uniquement ou HT + TTC.

### 2.2 Mode de saisie

Aucune occurrence de `price_entry_mode` n'a été trouvée dans le dépôt inspecté. Les formulaires `InvoiceBuilder` et `QuoteBuilder` présentent actuellement les champs comme des prix unitaires HT. La cible validée — un mode de saisie HT ou TTC unique au niveau de l'entreprise — n'est donc pas démontrée comme implémentée.

### 2.3 Calculs côté serveur

Les fonctions SQL de production `create_invoice_draft` et `create_quote_draft` recalculent les lignes et totaux côté serveur :
- quantité × prix unitaire ;
- remise ;
- base taxable ;
- taxe ;
- total de ligne et total du document.

Pour les devis, la fonction utilise le taux de la prestation dans `services.tax_rate`. Pour les factures, le taux est repris de la prestation ou de la ligne de commande source. La fonction `issue_invoice` revalide les conditions métier avant émission.

C'est un socle important à conserver. En revanche, ces RPC n'appliquent pas encore un mode de saisie HT/TTC central par organisation. Le calcul serveur doit être étendu seulement après définition de la règle de conversion et des snapshots, sans remplacer le calcul autoritaire par celui du navigateur.

## 3. Écart par rapport aux décisions validées

| Exigence validée | État constaté | Travail requis |
|---|---|---|
| Mode de saisie unique HT ou TTC par organisation | Non trouvé dans le code | Ajouter une configuration tenant et propager le mode aux formulaires et RPC |
| Mode d'affichage unique HT, TTC ou HT + TTC par organisation | Aujourd'hui stocké par modèle documentaire | Centraliser au niveau de l'organisation et supprimer les choix indépendants par type |
| Pas d'option « masquer les montants » | `none` existe | Retirer cette option dans le nouveau contrat global |
| Taux configurables et non hardcodés | Taux par prestation et `vat_rate` existent | Définir source de vérité, régime et taxes applicables sans écraser l'historique |
| Exonération et régime « sans taxe » | `vat_status` existe, mais usage métier à tracer | Cartographier les effets sur lignes, RPC, documents et comptabilité |
| Snapshot fiscal immuable au document définitif | Snapshots de paie et d'apparence repérés ; snapshot commercial fiscal à confirmer | Définir les champs immuables et vérifier les triggers/RPC |
| Calculs serveur | Déjà présents pour les drafts commerciaux | Les faire respecter par la nouvelle configuration centrale |

## 4. Risques avant modification

1. Ne pas remplacer aveuglément `services.tax_rate` par `company_settings.vat_rate` : les prestations et commandes peuvent porter des taux historiques différents.
2. Ne pas interpréter automatiquement `vat_status = A_VERIFIER` comme assujetti ou exonéré.
3. Ne pas recalculer les factures/devis déjà émis.
4. Ne pas modifier le registre de migrations pour faire correspondre artificiellement les fichiers.
5. Ne pas laisser l'aperçu navigateur et les RPC utiliser des règles différentes.
6. Ne pas retirer le mode par modèle avant d'avoir migré les réglages existants vers le paramètre d'organisation et vérifié l'absence de régression.

## 5. Proposition de séquencement

1. Extraire la configuration fiscale actuelle de chaque organisation et les taux des prestations.
2. Déterminer les valeurs effectives réellement utilisées, en distinguant paramètres, taux par prestation et snapshots de documents.
3. Définir une migration additive pour les deux modes d'organisation et la version de configuration.
4. Définir les règles de conversion HT/TTC et les arrondis côté serveur.
5. Adapter les RPC de création de devis/factures pour lire la configuration de l'organisation et figer les taux et règles dans le document.
6. Adapter les formulaires pour afficher les prix dans le mode de saisie choisi et les montants selon le mode d'affichage.
7. Migrer les paramètres des modèles documentaires, puis retirer les contrôles contradictoires.
8. Tester deux organisations avec des configurations différentes, les cas exonérés, les taux par ligne, les remises, les commandes et les documents historiques.

## 6. Conclusion

Le calcul commercial côté serveur existe déjà et doit être conservé. En revanche, les deux modes fiscaux validés ne sont pas encore centralisés comme demandé : le mode d'affichage est actuellement porté par les modèles documentaires, et le mode de saisie n'a pas été trouvé. La prochaine implémentation nécessite une migration additive, une stratégie de conversion explicite et des tests multi-tenant. Aucune modification de schéma n'est lancée dans cette étape.
