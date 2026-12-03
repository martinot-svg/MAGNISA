"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/current-org";
import { createAdminClient } from "@/lib/supabase/admin";
import { PERSONAL_BUDGET_ACCESS_COOKIE } from "@/lib/auth/personal-budget-access";

export async function returnToPersonalSpaceAction() {
  const { user } = await requireUser();
  const admin = createAdminClient();
  const { error: revokeError } = await (admin as any).from("personal_budget_access_grants").delete().eq("user_id", user.id);
  if (revokeError) throw new Error("Impossible de verrouiller le budget personnel avant de quitter cet espace.");
  const cookieStore = await cookies();
  cookieStore.delete("magnisa_active_org");
  cookieStore.delete(PERSONAL_BUDGET_ACCESS_COOKIE);
  redirect("/espace-personnel");
}

export async function selectOrganizationAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const organizationId = String(formData.get("organization_id") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!organizationId) throw new Error("Sélectionne une organisation.");
  if (!password || !user.email) throw new Error("Saisis le mot de passe de ton compte MAGNISA pour ouvrir cet espace.");
  const reauthenticated = await supabase.auth.signInWithPassword({ email: user.email, password });
  if (reauthenticated.error) throw new Error("Mot de passe incorrect. L’espace n’a pas été ouvert.");

  const { data: membership, error } = await supabase
    .from("organization_members")
    .select("organization_id")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error || !membership) throw new Error("Cette organisation ne fait pas partie de tes accès actifs.");

  const admin = createAdminClient();
  const { error: revokeError } = await (admin as any).from("personal_budget_access_grants").delete().eq("user_id", user.id);
  if (revokeError) throw new Error("Impossible de révoquer l’accès au budget personnel avant d’ouvrir l’entreprise.");

  const cookieStore = await cookies();
  cookieStore.delete(PERSONAL_BUDGET_ACCESS_COOKIE);
  cookieStore.set("magnisa_active_org", organizationId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/dashboard");
}
