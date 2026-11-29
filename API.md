# API HTTP

Toutes les routes de gestion nécessitent un contexte tenant résolu côté serveur.

- `GET /api/health` : santé application/base.
- `GET /api/domains` : domaines de l'organisation.
- `POST /api/domains` : `{ "name": "example.com" }`, crée une demande TXT.
- `GET /api/mailboxes` : boîtes de l'organisation.
- `POST /api/mailboxes` : `{ "domainId": "...", "localPart": "contact", "displayName": "Contact" }`.
- `GET /api/messages?mailboxId=...&folder=INBOX` : messages indexés.
- `PATCH /api/messages/:id` : `isRead`, `isStarred` ou `folder`.
- `POST /api/send` : `{ "mailboxId": "...", "to": ["dest@example.com"], "subject": "...", "text": "..." }`.

Les API retournent `401` si aucun contexte tenant de confiance n'est présent.
