/**
 * Integration boundary. In standalone mode, provide x-magnibox-organization-id
 * only behind a trusted reverse proxy. In Magnisa, replace this resolver with
 * a server-side adapter reading the authenticated Magnisa session and ACL.
 * Never trust a browser-supplied organization ID on a public deployment.
 */
export type TenantContext = { organizationId: string; actorId: string | null };
export async function resolveTenant(request: Request): Promise<TenantContext | null> {
  if (process.env.NODE_ENV === "production" && process.env.MAGNISA_AUTH_ADAPTER !== "header-proxy") {
    return null;
  }
  const organizationId = request.headers.get("x-magnibox-organization-id");
  if (!organizationId) return null;
  return { organizationId, actorId: request.headers.get("x-magnibox-actor-id") };
}