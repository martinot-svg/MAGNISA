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
      const status = await client.status("INBOX", { messages: true });
      const total = status.messages || 0;
      const start = Math.max(1, total - (input.limit || 30) + 1);
      for await (const msg of client.fetch(`${start}:*`, { envelope: true, flags: true, uid: true })) {
        rows.push({ uid: msg.uid, envelope: msg.envelope, flags: [...msg.flags] });
      }
    } finally { lock.release(); }
  } finally { await client.logout(); }
  return rows.reverse();
}