import { ImapFlow } from "imapflow";
/** Fetches recent mailbox headers from an IMAP account. Credentials must be server-side secrets. */
export async function fetchInbox(input: { user: string; password: string; limit?: number }) {
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || "localhost",
    port: Number(process.env.IMAP_PORT || 993),
    secure: process.env.IMAP_SECURE !== "false",
    auth: { user: input.user, pass: input.password },
    logger: false
  });
  const rows: Array<Record<string, unknown>> = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      // ImapFlow v1 exposes `exists` at runtime on the selected mailbox, but its
      // generated v1.0.181 declaration omits that field from the public type.
      const selectedMailbox = client.mailbox as unknown as { exists?: number } | false;
      const total = selectedMailbox && typeof selectedMailbox.exists === "number" ? selectedMailbox.exists : 0;
      const limit = Math.max(1, Math.floor(input.limit ?? 30));
      const start = Math.max(1, total - limit + 1);
      for await (const msg of client.fetch(`${start}:*`, { envelope: true, flags: true, uid: true })) {
        rows.push({ uid: msg.uid, envelope: msg.envelope, flags: [...msg.flags] });
      }
    } finally { lock.release(); }
  } finally { await client.logout(); }
  return rows.reverse();
}