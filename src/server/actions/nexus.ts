"use server";

import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission, type Permission } from "@/lib/permissions";

export async function updateNexusJobTitle(formData: FormData) {
  const ctx = await requireOrganization();
  if (!["owner", "admin"].includes(ctx.role)) throw new Error("Seuls le propriétaire et l'administrateur peuvent modifier la fiche membre.");
  if (!(await hasPermission(ctx, "users.manage"))) throw new Error("Accès refusé.");
  const userId = String(formData.get("userId") || "");
  const jobTitle = String(formData.get("jobTitle") || "").trim().slice(0, 100);
  if (!userId) throw new Error("Membre invalide.");
  const { error } = await ctx.supabase.rpc("nexus_set_member_job_title", {
    p_org: ctx.organizationId,
    p_user: userId,
    p_job_title: jobTitle || null,
  });
  if (error) throw new Error(error.message);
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

export async function setNexusRolePermission(formData: FormData) {
  const ctx = await requireOrganization();
  if (!["owner", "admin"].includes(ctx.role)) throw new Error("Seuls le propriétaire et l'administrateur peuvent configurer les profils de rôle.");
  if (!(await hasPermission(ctx, "users.manage"))) throw new Error("Accès refusé.");
  const role = String(formData.get("role") || "");
  const permission = String(formData.get("permission") || "") as Permission;
  const decision = String(formData.get("decision") || "inherit");
  const roles = ["admin","director","finance_manager","accountant","sales","cashier","hr","auditor","employee","viewer"];
  if (!roles.includes(role) || !permission) throw new Error("Rôle ou permission invalide.");
  const allowed = decision === "inherit" ? null : decision === "allow";
  if (allowed === true && !(await hasPermission(ctx, permission))) {
    throw new Error("Tu ne peux pas accorder une permission que tu ne possèdes pas.");
  }
  if (allowed === null) {
    const { error } = await ctx.supabase.from("role_permissions").delete()
      .eq("organization_id", ctx.organizationId).eq("role", role).eq("permission_key", permission);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await ctx.supabase.from("role_permissions").upsert({
      organization_id: ctx.organizationId,
      role,
      permission_key: permission,
      allowed,
      updated_at: new Date().toISOString(),
      updated_by: ctx.user.id,
    });
    if (error) throw new Error(error.message);
  }
  revalidatePath("/utilisateurs");
}
