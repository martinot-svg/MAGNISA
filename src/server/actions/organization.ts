"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/current-org";
import { PERSONAL_BUDGET_ACCESS_COOKIE } from "@/lib/auth/personal-budget-access";

export async function returnToPersonalSpaceAction() {
  await requireUser();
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
