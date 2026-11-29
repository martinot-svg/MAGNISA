"use server";

import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission, type Permission } from "@/lib/permissions";

export async function updateNexusJobTitle(formData: FormData) {
  const ctx = await requireOrganization();
  if (!(await hasPermission(ctx, "users.manage"))) throw new Error("Accès refusé.");
  const userId = String(formData.get("userId") || "");
  const jobTitle = String(formData.get("jobTitle") || "").trim().slice(0, 100);
  if (!userId) throw new Error("Membre invalide.");
  const { error } = await ctx.supabase
    .from("organization_members")
    .update({ job_title: jobTitle || null })
    .eq("organization_id", ctx.organizationId)
    .eq("user_id", userId)
    .eq("status", "active");
  if (error) throw new Error("Impossible de mettre à jour la fonction.");
  revalidatePath("/utilisateurs");
}

export async function setNexusUserPermission(formData: FormData) {
  const ctx = await requireOrganization();
  if (!(await hasPermission(ctx, "users.manage"))) throw new Error("Accès refusé.");
  const userId = String(formData.get("userId") || "");
  const permission = String(formData.get("permission") || "") as Permission;
  const decision = String(formData.get("decision") || "inherit");
  if (!userId || !permission) throw new Error("Paramètres invalides.");
  const allowed = decision === "inherit" ? null : decision === "allow";
  if (allowed === true && !(await hasPermission(ctx, permission))) {
    throw new Error("Tu ne peux pas accorder une permission que tu ne possèdes pas.");
  }
  const { error } = await ctx.supabase.rpc("nexus_set_user_permission", {
    p_org: ctx.organizationId,
    p_user: userId,
    p_permission: permission,
    p_allowed: allowed,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/utilisateurs");
}
