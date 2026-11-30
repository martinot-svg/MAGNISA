import { requireOrganization } from "@/lib/current-org";

export type TenantContext = {
  organizationId: string;
  actorId: string;
};

/**
 * Reuses Magnisa's full server-side authorization flow for Magnibox API calls.
 * Redirects raised by the page-oriented auth guard become an unauthenticated
 * API result; infrastructure and database errors continue to propagate.
 */
export async function resolveTenant(_request: Request): Promise<TenantContext | null> {
  try {
    const context = await requireOrganization();
    return {
      organizationId: context.organizationId,
      actorId: context.user.id,
    };
  } catch (error) {
    const digest =
      typeof error === "object" && error !== null && "digest" in error
        ? String(error.digest)
        : "";

    if (digest.startsWith("NEXT_REDIRECT")) return null;
    throw error;
  }
}
