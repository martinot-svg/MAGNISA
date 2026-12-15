import { redirect } from "next/navigation";
export type Permission =
  | "customers.create" | "services.create" | "quotes.create" | "quotes.edit" | "quotes.accept"
  | "orders.manage" | "invoices.create" | "invoices.issue" | "invoices.cancel"
  | "payments.record" | "expenses.record" | "treasury.transfer" | "suppliers.manage"
  | "inventory.view" | "inventory.manage" | "payroll.manage" | "payroll.pay"
  | "accounting.manage" | "reports.export" | "settings.manage" | "users.manage" | "audit.view"
  | "treasury.view" | "treasury.reconcile" | "finance.view" | "accounting.view" | "payroll.view" | "suppliers.view"
  | "reports.view" | "sales.view" | "billing.view" | "prospects.convert"
  | "commissions.contribute" | "commissions.view_own" | "commissions.view_team"
  | "commissions.policy.manage" | "commissions.calculate" | "commissions.approve"
  | "commissions.pay" | "commissions.audit"
  | "email.send" | "projects.manage" | "budget.manage";

const contributorPermissions: Permission[] = ["commissions.contribute", "commissions.view_own"];
const salesWorkflowPermissions: Permission[] = ["prospects.convert", "commissions.calculate"];
const teamCommissionPermissions: Permission[] = ["commissions.view_team", "commissions.audit"];
const financeCommissionPermissions: Permission[] = ["commissions.approve", "commissions.pay"];

const defaults: Record<string, Set<Permission>> = {
  owner: new Set<Permission>([
    "customers.create","services.create","quotes.create","quotes.edit","quotes.accept","orders.manage",
    "invoices.create","invoices.issue","invoices.cancel","payments.record","expenses.record",
    "treasury.transfer","suppliers.manage","payroll.manage","payroll.pay","accounting.manage",
    "reports.export","settings.manage","users.manage","audit.view",
    "treasury.view","treasury.reconcile","finance.view","accounting.view","payroll.view","suppliers.view","inventory.view",
    "inventory.manage","reports.view","sales.view","billing.view",
    "email.send","projects.manage","budget.manage",
    ...contributorPermissions, ...salesWorkflowPermissions, ...teamCommissionPermissions, "commissions.policy.manage"
  ]),
  admin: new Set<Permission>([
    "customers.create","services.create","quotes.create","quotes.edit","quotes.accept","orders.manage",
    "invoices.create","invoices.issue","invoices.cancel","payments.record","expenses.record",
    "treasury.transfer","suppliers.manage","payroll.manage","payroll.pay","accounting.manage",
    "reports.export","settings.manage","users.manage","audit.view",
    "treasury.view","treasury.reconcile","finance.view","accounting.view","payroll.view","suppliers.view","inventory.view",
    "inventory.manage","reports.view","sales.view","billing.view",
    "email.send","projects.manage","budget.manage",
    ...contributorPermissions, ...salesWorkflowPermissions, ...teamCommissionPermissions, "commissions.policy.manage"
  ]),
  director: new Set<Permission>([
    "customers.create","services.create","quotes.create","quotes.edit","quotes.accept","orders.manage",
    "invoices.create","invoices.issue","payments.record","expenses.record","treasury.transfer",
    "suppliers.manage","reports.export","audit.view","treasury.view","treasury.reconcile","finance.view","accounting.view",
    "suppliers.view","inventory.view","inventory.manage","reports.view","sales.view","billing.view",
    "email.send","projects.manage","budget.manage",
    ...contributorPermissions, ...salesWorkflowPermissions, ...teamCommissionPermissions
  ]),
  finance_manager: new Set<Permission>([
    "invoices.issue","invoices.cancel","payments.record","expenses.record","treasury.transfer",
    "suppliers.manage","payroll.pay","accounting.manage","reports.export","audit.view","treasury.view","treasury.reconcile",
    "finance.view","accounting.view","payroll.view","suppliers.view","inventory.view","inventory.manage",
    "reports.view","billing.view","email.send","budget.manage", ...contributorPermissions, ...salesWorkflowPermissions,
    ...teamCommissionPermissions, ...financeCommissionPermissions, "commissions.policy.manage"
  ]),
  accountant: new Set<Permission>([
    "invoices.issue","payments.record","expenses.record","suppliers.manage","payroll.manage",
    "accounting.manage","reports.export","audit.view","treasury.view","treasury.reconcile","finance.view","accounting.view",
    "payroll.view","suppliers.view","inventory.view","inventory.manage","reports.view","billing.view",
    "email.send","budget.manage",
    ...contributorPermissions, ...salesWorkflowPermissions, ...teamCommissionPermissions, ...financeCommissionPermissions
  ]),
  sales: new Set<Permission>([
    "customers.create","services.create","quotes.create","quotes.edit","orders.manage","sales.view",
    "inventory.view","billing.view","email.send","projects.manage",
    ...contributorPermissions, ...salesWorkflowPermissions
  ]),
  cashier: new Set<Permission>(["payments.record","expenses.record","treasury.view","billing.view", ...contributorPermissions]),
  hr: new Set<Permission>(["payroll.manage","payroll.view", ...contributorPermissions]),
  auditor: new Set<Permission>(["reports.export","audit.view","accounting.view","inventory.view","reports.view","billing.view", ...teamCommissionPermissions]),
  employee: new Set<Permission>([...contributorPermissions]),
  viewer: new Set<Permission>()
};

type PermissionContext = {
  supabase: any;
  organizationId: string;
  role: string;
  user?: { id: string };
};

async function getUserOverride(ctx: PermissionContext, permission: Permission) {
  if (!ctx.user?.id) return null;
  const { data, error } = await ctx.supabase
    .from("nexus_user_permissions")
    .select("allowed")
    .eq("organization_id", ctx.organizationId)
    .eq("user_id", ctx.user.id)
    .eq("permission_key", permission)
    .maybeSingle();
  if (error) throw new Error("Impossible de vérifier les permissions individuelles. Action refusée.");
  return data ? data.allowed === true : null;
}

export async function assertPermission(ctx: PermissionContext, permission: Permission) {
  if (permission === "commissions.approve" || permission === "commissions.pay") {
    if (ctx.role !== "finance_manager" && ctx.role !== "accountant") {
      throw new Error("Cette opération est réservée à l'équipe Finance.");
    }
    const individualFinance = await getUserOverride(ctx, permission);
    if (individualFinance === false) throw new Error("Cette permission financière est refusée à cet utilisateur.");
    const { data: roleFinance, error: roleFinanceError } = await ctx.supabase
      .from("role_permissions").select("allowed")
      .eq("organization_id", ctx.organizationId).eq("role", ctx.role)
      .eq("permission_key", permission).maybeSingle();
    if (roleFinanceError) throw new Error("Impossible de vérifier les permissions financières.");
    if (roleFinance?.allowed === false) throw new Error("Cette permission financière est refusée à ce rôle.");
    return;
  }
  if (ctx.role === "owner") return;
  const individual = await getUserOverride(ctx, permission);
  if (individual !== null) {
    if (!individual) throw new Error("Action non autorisée pour cet utilisateur.");
    return;
  }
  const { data, error } = await ctx.supabase
    .from("role_permissions").select("allowed")
    .eq("organization_id", ctx.organizationId).eq("role", ctx.role)
    .eq("permission_key", permission).maybeSingle();
  if (error) throw new Error("Impossible de vérifier les permissions. Action refusée.");
  const allowed = data ? !!data.allowed : !!defaults[ctx.role]?.has(permission);
  if (!allowed) throw new Error("Action non autorisée pour ce rôle.");
}

export async function hasPermission(ctx: PermissionContext, permission: Permission) {
  if (permission === "commissions.approve" || permission === "commissions.pay") {
    if (ctx.role !== "finance_manager" && ctx.role !== "accountant") return false;
    const individualFinance = await getUserOverride(ctx, permission);
    if (individualFinance !== null) return individualFinance;
    const { data: roleFinance, error: roleFinanceError } = await ctx.supabase
      .from("role_permissions").select("allowed")
      .eq("organization_id", ctx.organizationId).eq("role", ctx.role)
      .eq("permission_key", permission).maybeSingle();
    if (roleFinanceError) throw new Error("Impossible de vérifier les permissions financières.");
    return roleFinance ? roleFinance.allowed === true : true;
  }
  if (ctx.role === "owner") return true;
  const individual = await getUserOverride(ctx, permission);
  if (individual !== null) return individual;
  const { data, error } = await ctx.supabase
    .from("role_permissions").select("allowed")
    .eq("organization_id", ctx.organizationId).eq("role", ctx.role)
    .eq("permission_key", permission).maybeSingle();
  if (error) throw new Error("Impossible de vérifier les permissions. Accès refusé.");
  return data ? !!data.allowed : !!defaults[ctx.role]?.has(permission);
}

export async function getEffectivePermissions(ctx: PermissionContext) {
  const effective = new Set<Permission>(defaults[ctx.role] ?? []);
  if (ctx.role === "owner") return effective;
  const [{ data: roleRows = [], error: roleError }, { data: userRows = [], error: userError }] = await Promise.all([
    ctx.supabase.from("role_permissions").select("permission_key,allowed")
      .eq("organization_id", ctx.organizationId).eq("role", ctx.role),
    ctx.user?.id
      ? ctx.supabase.from("nexus_user_permissions").select("permission_key,allowed")
          .eq("organization_id", ctx.organizationId).eq("user_id", ctx.user.id)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (roleError || userError) throw new Error("Impossible de charger les permissions effectives.");
  for (const row of roleRows as Array<{ permission_key: Permission; allowed: boolean }>) {
    if (row.allowed) effective.add(row.permission_key);
    else effective.delete(row.permission_key);
  }
  for (const row of userRows as Array<{ permission_key: Permission; allowed: boolean }>) {
    if (row.allowed) effective.add(row.permission_key);
    else effective.delete(row.permission_key);
  }
  return effective;
}

export async function requirePermission(ctx: PermissionContext, permission: Permission) {
  if (!(await hasPermission(ctx, permission))) redirect("/dashboard?access=denied");
}