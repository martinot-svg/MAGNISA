import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { resolveTenant } from "@/server/tenant";
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const { id } = await ctx.params; const body = await req.json();
  const message = await db.message.findFirst({ where: { id, mailbox: { organizationId: tenant.organizationId } } });
  if (!message) return jsonError("Message introuvable.", 404);
  const updated = await db.message.update({ where: { id }, data: { ...(typeof body.isRead === "boolean" ? { isRead: body.isRead } : {}), ...(typeof body.isStarred === "boolean" ? { isStarred: body.isStarred } : {}), ...(body.folder ? { folder: body.folder } : {}) } });
  return NextResponse.json({ message: updated });
}