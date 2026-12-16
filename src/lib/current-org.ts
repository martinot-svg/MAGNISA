import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const requireUser = cache(async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("account_status")
    .eq("id", user.id)
    .maybeSingle();

  if (
    !user.email_confirmed_at ||
    profile?.account_status === "pending_verification"
  ) {
    redirect(`/verify-email?email=${encodeURIComponent(user.email || "")}`);
  }

  if (profile?.account_status === "suspended") {
    redirect("/login?status=suspended");
  }

  // Fail closed: a confirmed Auth user must have a private, server-validated
  // majority record before using protected MAGNISA application routes.
  const { data: majorityChecked, error: majorityError } = await supabase.rpc("has_magnisa_signup_age_check");
  if (majorityError) throw new Error("Impossible de vérifier la majorité du compte.");
  if (majorityChecked !== true) redirect("/verify-majority");

  return { supabase, user };
});

export const requireOrganization = cache(async function requireOrganization() {
  const { supabase, user } = await requireUser();

  const { data: memberships, error } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) {
    throw new Error("Impossible de charger les organisations autorisées.");
  }

  if (!memberships?.length) redirect("/espace-personnel");

  const cookieStore = await cookies();
  const selectedOrganizationId = cookieStore.get("magnisa_active_org")?.value;

  if (selectedOrganizationId) {
    const selectedMembership = memberships.find(
      (membership) => membership.organization_id === selectedOrganizationId,
    );

    if (!selectedMembership) redirect("/choisir-organisation");

    return {
      supabase,
      user,
      organizationId: selectedMembership.organization_id as string,
      role: selectedMembership.role as string,
    };
  }

  // L’accès à une entreprise doit toujours résulter d’un choix explicite.
  // Même avec une seule adhésion, l’espace personnel reste la destination par défaut.
  redirect("/espace-personnel");
});
