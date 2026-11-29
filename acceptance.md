# Tests d'acceptation à exécuter avant production

- [ ] `npm install` et `npx prisma validate`
- [ ] `npm run build`
- [ ] migration propre sur une base vide
- [ ] aucun accès inter-organisation via toutes les routes
- [ ] session Magnisa requise en production
- [ ] SMTP : envoi vers boîtes externes + gestion des erreurs
- [ ] IMAP : synchronisation UID, MIME, pièces jointes, déduplication
- [ ] SPF/DKIM/DMARC/PTR validés depuis l'extérieur
- [ ] preuve DNS TXT vérifiée par résolveur public
- [ ] provisionnement et révocation de boîte réels
- [ ] quotas, limites d'envoi et anti-abus
- [ ] sauvegarde/restauration testées
- [ ] audit sécurité et tests de charge
