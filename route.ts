import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { resolveTenant } from "@/server/tenant";
const schema = z.object({ name: z.string().min(3).max(253).transform(v => v.toLowerCase().trim()) });
export async function GET(req: Request) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const domains = await db.domain.findMany({ where: { organizationId: tenant.organizationId }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ domains });
}
export async function POST(req: Request) {
  const tenant = await resolveTenant(req); if (!tenant) return jsonError("Authentification Magnisa requise.", 401);
  const parsed = schema.safeParse(await req.json()); if (!parsed.success) return jsonError("Nom de domaine invalide.");
  const name = parsed.data.name.replace(/^https?:\\/\\//, "").replace(/\\/$/, "");
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$/.test(name)) return jsonError("Format de domaine invalide.");
  const verificationToken = `magnibox-verification=${crypto.randomUUID()}`;
  try {
    const domain = await db.domain.create({ data: { organizationId: tenant.organizationId, name, verificationToken } });
    await db.auditEvent.create({ data: { organizationId: tenant.organizationId, actorExternalId: tenant.actorId, action: "domain.created", resourceType: "domain", resourceId: domain.id } });
    return NextResponse.json({ domain, dns: { type: "TXT", host: `_magnibox.${name}`, value: verificationToken }, note: "Ajoutez cet enregistrement DNS puis lancez la vérification." }, { status: 201 });
  } catch { return jsonError("Ce domaine existe déjà pour cette organisation."); }
}