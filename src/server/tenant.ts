import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export type TenantContext = {
  organizationId: string;
  actorId: string;
};

/**
 * Resolves the current Magnisa user and one of their active organization
 * memberships from the server-side Supabase session. Never trusts a
 * browser-supplied organization or actor header.
 */
export async function resolveTenant(_request: Request): Promise<TenantContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) return null;

  const { data: memberships, error: membershipError } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(50);

  if (membershipError || !memberships?.length) return null;

  const cookieStore = await cookies();
  const selectedOrganizationId = cookieStore.get("magnisa_active_org")?.value;

  const membership = selectedOrganizationId
    ? memberships.find((item) => item.organization_id === selectedOrganizationId)
    : memberships.length === 1
      ? memberships[0]
      : null;

  if (!membership) return null;

  return {
    organizationId: membership.organization_id,
    actorId: user.id,
  };
}
