import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { resolveTenant } from "@/server/tenant";
const schema = z.object({ domainId: z.string().min(1), localPart: z.string().regex(/^[a-z0-9._-]{1,64}$/), displayName: z.string().max(120).optional(), ownerExternalId: z.string().max(128).optional() });
export async function GET(req: Request) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const mailboxes = await db.mailbox.findMany({ where: { organizationId: tenant.organizationId }, include: { domain: true }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ mailboxes });
}
export async function POST(req: Request) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const parsed = schema.safeParse(await req.json()); if (!parsed.success) return jsonError("Données de boîte mail invalides.");
  const domain = await db.domain.findFirst({ where: { id: parsed.data.domainId, organizationId: tenant.organizationId, status: "ACTIVE" } });
  if (!domain) return jsonError("Le domaine doit être vérifié et actif.", 409);
  const address = `${parsed.data.localPart}@${domain.name}`;
  try {
    const mailbox = await db.mailbox.create({ data: { organizationId: tenant.organizationId, domainId: domain.id, localPart: parsed.data.localPart, address, displayName: parsed.data.displayName, ownerExternalId: parsed.data.ownerExternalId, status: "PENDING" } });
    await db.auditEvent.create({ data: { organizationId: tenant.organizationId, actorExternalId: tenant.actorId, action: "mailbox.requested", resourceType: "mailbox", resourceId: mailbox.id } });
    return NextResponse.json({ mailbox, provisioning: "pending", message: "La boîte est enregistrée. Activez un adaptateur de provisionnement serveur pour créer le compte chez le fournisseur mail." }, { status: 201 });
  } catch { return jsonError("Cette adresse existe déjà."); }
}