import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { resolveTenant } from "@/server/tenant";
export async function GET(req: Request) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const url = new URL(req.url); const mailboxId = url.searchParams.get("mailboxId"); const folder = url.searchParams.get("folder") || "INBOX";
  if (!mailboxId) return jsonError("mailboxId requis.");
  const mailbox = await db.mailbox.findFirst({ where: { id: mailboxId, organizationId: tenant.organizationId } });
  if (!mailbox) return jsonError("Boîte introuvable.", 404);
  const messages = await db.message.findMany({ where: { mailboxId, folder: folder as never }, orderBy: { receivedAt: "desc" }, take: 100 });
  return NextResponse.json({ messages });
}