import {requireOrganization} from "@/lib/current-org";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";
import {requirePermission} from "@/lib/permissions";

export async function loadPayslip(id: string) {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "payroll.view");
  const {supabase, organizationId} = ctx;
  const [slipResult, organizationResult, settingsResult, templateResult, snapshotResult] = await Promise.all([
    supabase.from("payslips")
      .select("*,employees(first_name,last_name,email,employee_number,job_title),payroll_runs(period_start,period_end)")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    supabase.from("organizations").select("name,currency,smie_partner_name").eq("id", organizationId).single(),
    supabase.from("company_settings_member_view")
      .select("trade_name,legal_name,address,logo_url,logo_storage_path,logo_inverse_storage_path,document_theme")
      .eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_templates").select("configuration")
      .eq("organization_id", organizationId).eq("document_type", "payslip")
      .eq("is_default", true).limit(1).maybeSingle(),
    supabase.from("document_appearance_snapshots").select("appearance")
      .eq("organization_id", organizationId).eq("document_type", "payslip")
      .eq("document_id", id).maybeSingle(),
  ]);

  if (slipResult.error || organizationResult.error || settingsResult.error || templateResult.error || snapshotResult.error) {
    console.error("Payslip data loading failed", {
      slip: slipResult.error?.message,
      organization: organizationResult.error?.message,
      settings: settingsResult.error?.message,
      template: templateResult.error?.message,
      snapshot: snapshotResult.error?.message,
    });
    throw new Error("Impossible de charger toutes les données nécessaires au bulletin.");
  }
  const slip = slipResult.data;
  if (!slip) return null;

  const periodEnd = String((slip as any).payroll_runs?.period_end || "");
  const {data: smieRules, error: smieError} = await supabase.from("payroll_rule_sets")
    .select("smie_partner_name,effective_from,effective_to")
    .eq("organization_id", organizationId).eq("status", "validated")
    .lte("effective_from", periodEnd).order("effective_from", {ascending: false});
  if (smieError) throw new Error("Impossible de charger les règles historiques de paie.");

  const organization = organizationResult.data;
  const settings = settingsResult.data;
  const smiePartner = (smieRules || []).find((rule: any) =>
    !rule.effective_to || rule.effective_to >= periodEnd
  )?.smie_partner_name || organization?.smie_partner_name || null;

  const d: any = slip;
  const period = String(d.payroll_runs?.period_start || "") + " au " + String(d.payroll_runs?.period_end || "");
  const employee = [d.employees?.first_name, d.employees?.last_name].filter(Boolean).join(" ");
  const number = "BPA-" + String(d.id).slice(0, 8).toUpperCase();
  const captured = snapshotResult.data?.appearance as
    | {company?: Record<string, any>; template?: Record<string, any>}
    | undefined;
  const isFinalized = String(d.status || "").toLowerCase() !== "draft";
  const appearance = isFinalized ? captured : undefined;
  const visual = appearance?.company || settings;
  const logoUrl = await resolveOrganizationLogoUrl(supabase, visual || {}, settings || {});
  const data = {
    theme: visual?.document_theme,
    template: appearance ? appearance.template : templateResult.data?.configuration,
    smiePartner,
    logoUrl,
    fiscalSnapshot: d.fiscal_snapshot || null,
    company: visual?.trade_name || visual?.legal_name || organization?.name || "Entreprise",
    address: visual?.address,
    employee,
    number,
    period,
    currency: organization?.currency || "MGA",
    status: d.status,
    values: d as Record<string, number>,
  };
  return {ctx, slip: d, data, email: String(d.employees?.email || "")};
}
