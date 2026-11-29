import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, requireEnv } from "@/lib/http";
import { resolveTenant } from "@/server/tenant";
import { sendMail } from "@/server/smtp";
const schema = z.object({ mailboxId: z.string(), to: z.array(z.string().email()).min(1), cc: z.array(z.string().email()).optional(), subject: z.string().max(998), text: z.string().max(1000000).optional(), html: z.string().max(1000000).optional() });
export async function POST(req: Request) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const parsed = schema.safeParse(await req.json()); if (!parsed.success) return jsonError("Contenu du message invalide.");
  const mailbox = await db.mailbox.findFirst({ where: { id: parsed.data.mailboxId, organizationId: tenant.organizationId, status: "ACTIVE" }, include: { domain: true } });
  if (!mailbox || mailbox.domain.status !== "ACTIVE") return jsonError("Boîte mail inactive.", 409);
  try {
    const result = await sendMail({ from: `${mailbox.displayName || mailbox.localPart} <${mailbox.address}>`, to: parsed.data.to, cc: parsed.data.cc, subject: parsed.data.subject, text: parsed.data.text, html: parsed.data.html });
    const saved = await db.message.create({ data: { mailboxId: mailbox.id, folder: "SENT", fromAddress: mailbox.address, toAddresses: parsed.data.to, ccAddresses: parsed.data.cc || [], subject: parsed.data.subject, textBody: parsed.data.text, htmlBody: parsed.data.html, messageId: result.messageId } });
    await db.auditEvent.create({ data: { organizationId: tenant.organizationId, actorExternalId: tenant.actorId, action: "message.sent", resourceType: "message", resourceId: saved.id } });
    return NextResponse.json({ message: saved, accepted: result.accepted }, { status: 201 });
  } catch (e) { return jsonError(e instanceof Error ? e.message : "Échec d'envoi SMTP.", 502); }
}