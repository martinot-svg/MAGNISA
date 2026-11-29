import { ImapFlow } from "imapflow";

type ImapFlowV1RuntimeApi = {
  mailbox: false | { exists: number };
  fetch(
    range: string,
    query: { envelope: true; flags: true; uid: true }
  ): AsyncIterable<{
    uid: number;
    envelope: unknown;
    flags: Set<string>;
  }>;
};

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
      // ImapFlow 1.0.181 exposes these members at runtime, but its generated
      // declarations omit them; keep the assertion scoped to this adapter.
      const imap = client as unknown as ImapFlowV1RuntimeApi;
      const total = imap.mailbox && Number.isFinite(imap.mailbox.exists)
        ? Math.max(0, imap.mailbox.exists)
        : 0;
      const limit = Math.max(1, Math.floor(input.limit ?? 30));
      const start = Math.max(1, total - limit + 1);
      for await (const msg of imap.fetch(`${start}:*`, { envelope: true, flags: true, uid: true })) {
        rows.push({ uid: msg.uid, envelope: msg.envelope, flags: [...msg.flags] });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
  return rows.reverse();
}
