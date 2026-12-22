import { DisplayAmount } from "@/components/currency-display-context";
import { formatDateDisplay } from "@/lib/date-format";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission, requirePermission } from "@/lib/permissions";
import { money } from "@/lib/money";
import { EmptyState } from "@/components/empty-state";
import { PayrollGrossPreview } from "@/components/payroll-gross-preview";
import { calculatePayrollAmounts } from "@/lib/payroll/calculate-payroll";
import { classifyIrsaCompensation, calculateOvertimeIrsa } from "@/lib/payroll/irsa-compensation";
import { compensationOptions, customCompensationCode } from "@/lib/payroll/compensation-options";
import { OtherEarningsTypeField } from "@/components/other-earnings-type-field";
import { FormDialog } from "@/components/form-dialog";
import { ScopedBusinessAddressFields } from "@/components/scoped-business-address-fields";

async function createEmployee(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payroll.manage");

  const first = String(fd.get("first_name") || "").trim();
  const last = String(fd.get("last_name") || "").trim();
  if (!first || !last) throw new Error("Nom et prénom requis.");

  const base = Number(fd.get("base_salary") || 0);
  if (!Number.isFinite(base) || base < 0) throw new Error("Salaire invalide.");

  const dependants=Number(fd.get("irsa_dependants") || 0);
  if (!Number.isInteger(dependants) || dependants<0 || dependants>30) throw new Error("Nombre de personnes à charge invalide.");

  const { error } = await ctx.supabase.from("employees").insert({
    organization_id: ctx.organizationId,
    employee_number: String(fd.get("employee_number") || "") || null,
    first_name: first,
    last_name: last,
    email: String(fd.get("email") || "") || null,
    phone: String(fd.get("phone") || "") || null,
    address: String(fd.get("employee_address") || "") || null,
    job_title: String(fd.get("job_title") || "") || null,
    contract_type: String(fd.get("contract_type") || "") || null,
    hire_date: String(fd.get("hire_date") || "") || null,
    base_salary: base,
    irsa_dependants: dependants,
    payment_method: String(fd.get("payment_method") || "bank_transfer"),
  });

  if (error) throw new Error(error.message);
  revalidatePath("/paie");
}

async function updateEmployeeDependants(fd: FormData) {
  "use server";
  const ctx=await requireOrganization();
  await assertPermission(ctx,"payroll.manage");
  const id=String(fd.get("employee_id")||"");
  const count=Number(fd.get("irsa_dependants"));
  const authorized=fd.get("irsa_deduction_authorized")==="on";
  const reference=String(fd.get("irsa_deduction_authorization_reference")||"").trim();
  const authorizedFrom=String(fd.get("irsa_deduction_authorized_from")||"").trim()||null;
  const authorizedTo=String(fd.get("irsa_deduction_authorized_to")||"").trim()||null;
  if (!id || !Number.isInteger(count) || count<0 || count>30) throw new Error("Nombre de personnes à charge invalide.");
  if (authorized && !reference) throw new Error("La référence de la notification écrite du service fiscal est obligatoire.");
  if (authorizedFrom && authorizedTo && authorizedTo < authorizedFrom) throw new Error("La date de fin de validité doit être postérieure à la date de début.");
  const {error}=await ctx.supabase.from("employees").update({
    irsa_dependants:count,
    irsa_deduction_authorized:authorized,
    irsa_deduction_authorization_reference:reference||null,
    irsa_deduction_authorized_from:authorizedFrom,
    irsa_deduction_authorized_to:authorizedTo,
  }).eq("organization_id",ctx.organizationId).eq("id",id);
  if(error) throw new Error(error.message);
  revalidatePath("/paie");
}

async function createRun(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payroll.manage");

  const start = String(fd.get("period_start") || "");
  const end = String(fd.get("period_end") || "");
  if (!start || !end || end < start) throw new Error("Période invalide.");

  const { error } = await ctx.supabase.from("payroll_runs").insert({
    organization_id: ctx.organizationId,
    period_start: start,
    period_end: end,
    status: "draft",
    created_by: ctx.user.id,
  });

  if (error) throw new Error(error.message);
  revalidatePath("/paie");
}

async function saveVariableDraft(fd: FormData) {
  "use server";
  const ctx=await requireOrganization();
  await assertPermission(ctx,"payroll.manage");
  const runId=String(fd.get("payroll_run_id")||"");
  const employeeId=String(fd.get("employee_id")||"");
  const keys=["bonuses","overtime","other_earnings","taxable_supplementary_pension","employee_supplementary_pension","advances_recovered","other_deductions"] as const;
  const amounts=Object.fromEntries(keys.map(key=>[key,Number(fd.get(key)??0)]));
  if(Object.values(amounts).some(v=>!Number.isFinite(v)||v<0||v>1000000000000))throw new Error("Montants du brouillon invalides.");
  const [{data:run},{data:employee}]=await Promise.all([
    ctx.supabase.from("payroll_runs").select("id,status").eq("id",runId).eq("organization_id",ctx.organizationId).maybeSingle(),
    ctx.supabase.from("employees").select("id,status").eq("id",employeeId).eq("organization_id",ctx.organizationId).maybeSingle(),
  ]);
  if(!run||!["draft","calculated","review"].includes(run.status)||!employee||employee.status!=="active")
    throw new Error("Sélectionnez un salarié actif et une période de paie modifiable.");
  const {error}=await ctx.supabase.from("payroll_variable_drafts").upsert({
    organization_id:ctx.organizationId,payroll_run_id:runId,employee_id:employeeId,
    ...amounts,created_by:ctx.user.id,updated_at:new Date().toISOString()
  },{onConflict:"organization_id,payroll_run_id,employee_id"});
  if(error)throw new Error("Brouillon non enregistré : "+error.message);
  revalidatePath("/paie");
  redirect("/paie?draft_saved=1");
}

async function createPayslip(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payroll.manage");

  const moneyFields = [
    "bonuses",
    "overtime",
    "other_earnings",
    "taxable_supplementary_pension",
    "employee_supplementary_pension",
    "employee_social",
    "employee_health",
    "income_tax",
    "advances_recovered",
    "other_deductions",
    "employer_social",
    "employer_health",
  ] as const;

  const amounts = Object.fromEntries(
    moneyFields.map((key) => [key, Number(fd.get(key) || 0)])
  ) as Record<(typeof moneyFields)[number], number>;

  if (Object.values(amounts).some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error("Les éléments de paie doivent être des montants positifs ou nuls.");
  }

  const otherEarningsSelection = String(fd.get("other_earnings_code") || "");
  const otherEarningsCustomLabel = String(fd.get("other_earnings_custom_label") || "").trim();
  let otherEarningsCode = otherEarningsSelection;
  if (amounts.other_earnings > 0) {
    if (!otherEarningsSelection) throw new Error("Sélectionne le type des autres gains renseignés.");
    if (otherEarningsSelection === "other_custom") {
      if (!otherEarningsCustomLabel) throw new Error("Précise l'autre rémunération.");
      otherEarningsCode = customCompensationCode(otherEarningsCustomLabel);
    } else if (!compensationOptions.some(([value]) => value === otherEarningsSelection && value !== "other_custom")) {
      throw new Error("Type de rémunération invalide.");
    }
  }

  const runId=String(fd.get("payroll_run_id")||"");
  const employeeId=String(fd.get("employee_id")||"");
  const [{data:run,error:runError},{data:employee,error:employeeError}]=await Promise.all([
    ctx.supabase.from("payroll_runs").select("period_start,period_end").eq("organization_id",ctx.organizationId).eq("id",runId).single(),
    ctx.supabase.from("employees").select("base_salary,irsa_dependants,irsa_deduction_authorized,irsa_deduction_authorization_reference,irsa_deduction_authorized_from,irsa_deduction_authorized_to").eq("organization_id",ctx.organizationId).eq("id",employeeId).single(),
  ]);
  if(runError||employeeError||!run||!employee)throw new Error("Salarié ou période introuvable.");
  const {data:rules,error:ruleError}=await ctx.supabase.from("payroll_rule_sets").select("*").eq("organization_id",ctx.organizationId).eq("status","validated").lte("effective_from",run.period_end).order("effective_from",{ascending:false});
  if(ruleError)throw new Error(ruleError.message);
  const applicable=(rules||[]).filter((r:any)=>!r.effective_to||r.effective_to>=run.period_end);
  if(applicable.length!==1)throw new Error("Le calcul automatique exige un unique référentiel réglementaire validé pour cette période. Consulte Paramètres de paie - Madagascar.");
  const rule=applicable[0];
  if(rule.rounding_policy!=="floor_100"||!Array.isArray(rule.irsa_brackets)||rule.irsa_brackets.length===0||rule.cnaps_monthly_ceiling==null||rule.health_monthly_ceiling==null)throw new Error("Référentiel incomplet : l'IRSA, les arrondis et les plafonds doivent être contrôlés avant calcul.");
  const baseSalary=Number(employee.base_salary);
  if (!Number.isFinite(baseSalary) || baseSalary < 0) throw new Error("Salaire de base invalide.");
  const gross=baseSalary+amounts.bonuses+amounts.overtime+amounts.other_earnings;
  if (!Number.isFinite(gross) || gross < 0) throw new Error("Salaire brut invalide.");

  const overtimeHours=Number(fd.get("overtime_hours")||0);
  const overtimeHourlyRate=Number(fd.get("overtime_hourly_rate")||0);
  const overtimePremiumPercent=Number(fd.get("overtime_premium_percent")||0);
  const overtimeAdditionalPremiums=Number(fd.get("overtime_additional_premiums")||0);
  const overtimeIsCadre=fd.get("overtime_is_cadre")==="on";
  const overtimeRecordReconciled=fd.get("overtime_record_reconciled")==="on";
  const overtimeRecordReference=String(fd.get("overtime_record_reference")||"").trim();
  const overtimeCategory=String(fd.get("overtime_category")||"regular");
  if(!["regular","night","sunday","holiday","night_holiday"].includes(overtimeCategory))throw new Error("Catégorie d’heures supplémentaires inconnue.");
  if(amounts.overtime>0){
    const schedules=Array.isArray(rule.overtime_premium_rules)?rule.overtime_premium_rules:[];
    const matching=schedules.filter((entry:any)=>entry.category===overtimeCategory
      && String(entry.effectiveFrom||"")<=String(run.period_end)
      && (!entry.effectiveTo||String(entry.effectiveTo)>=String(run.period_end)));
    if(matching.length!==1)throw new Error("Aucune majoration officielle unique et datée n'est configurée pour cette catégorie d'heures supplémentaires.");
    const schedule=matching[0];
    if(!schedule.legalReference||!schedule.ruleVersion||!Number.isFinite(Number(schedule.premiumPercent))
      ||Number(schedule.premiumPercent)<0||Number(schedule.premiumPercent)>500)
      throw new Error("La majoration de cette catégorie doit comporter un taux et une référence réglementaire vérifiés.");
    if(Math.abs(overtimePremiumPercent-Number(schedule.premiumPercent))>0.0001)
      throw new Error("La majoration saisie ne correspond pas au référentiel applicable à la période.");
  }
  if(amounts.overtime>0 && String(run.period_start).slice(0,7)!==String(run.period_end).slice(0,7))throw new Error("Le calcul de l’exonération des 20 premières heures exige une période de paie contenue dans un seul mois civil.");
  if(amounts.overtime>0 && (!overtimeRecordReference || overtimeHours<=0 || overtimeHourlyRate<=0 || !overtimeRecordReconciled))
    throw new Error("Les heures supplémentaires exigent les heures, le taux horaire, la majoration et un relevé mensuel rapproché avec référence justificative.");
  if(amounts.overtime===0 && (overtimeHours>0 || overtimeAdditionalPremiums>0))
    throw new Error("Les heures et primes supplémentaires ne peuvent être renseignées sans montant d'heures supplémentaires.");

  const {data:priorSlips,error:priorSlipsError}=await ctx.supabase.from("payslips")
    .select("overtime,fiscal_snapshot,payroll_runs(period_end)")
    .eq("organization_id",ctx.organizationId).eq("employee_id",employeeId);
  if(priorSlipsError)throw new Error(priorSlipsError.message);
  const currentMonth=String(run.period_end).slice(0,7);
  let priorMonthHours=0;
  for(const prior of priorSlips||[]){
    const priorMonth=String((prior as any).payroll_runs?.period_end||"").slice(0,7);
    if(priorMonth!==currentMonth)continue;
    const snap=(prior as any).fiscal_snapshot;
    if(!snap && Number((prior as any).overtime||0)>0)
      throw new Error("Un bulletin antérieur du même mois ne possède pas de détail d'heures historisé : exonération mensuelle non calculable sans risque de double avantage.");
    priorMonthHours+=Number(snap?.overtime?.totalHours||0);
  }
  const overtimeTax=amounts.overtime>0 ? calculateOvertimeIrsa({
    totalHours:overtimeHours,
    hourlyRate:overtimeHourlyRate,
    premiumRate:overtimePremiumPercent/100,
    overtimePay:amounts.overtime,
    additionalPremiums:overtimeAdditionalPremiums,
    isCadre:overtimeIsCadre,
    timeRecordReconciled:overtimeRecordReconciled,
    monthlyExemptHoursLimit:Math.max(0,20-priorMonthHours),
  }) : {exemptHours:0,taxableHours:0,exemptAmount:0,taxableAmount:0,exemptionApplied:false};

  const configuredCompensationRules=Array.isArray(rule.irsa_compensation_rules)?rule.irsa_compensation_rules:[];
  const protectedCodes=["base_salary","bonuses","overtime","taxable_supplementary_pension"];
  if(configuredCompensationRules.some((r:any)=>protectedCodes.includes(String(r.code))))
    throw new Error("Les classifications du salaire de base, des heures supplémentaires et de la retraite complémentaire sont gérées par les règles légales intégrées.");
  const legalRules=[
    {code:"base_salary",treatment:"fully_taxable",legalReference:"CGI Madagascar, article 01.03.02 ; https://www.impots.mg/explorer?path=%2Flegislation%2FCodes+et+Manuels",ruleVersion:String(rule.id),effectiveFrom:String(rule.effective_from)},
    {code:"bonuses",treatment:"fully_taxable",legalReference:"CGI Madagascar, article 01.03.02 (primes et gratifications) ; https://www.impots.mg/explorer?path=%2Flegislation%2FCodes+et+Manuels",ruleVersion:String(rule.id),effectiveFrom:String(rule.effective_from)},
    {code:"overtime",treatment:"special",legalReference:"Décision DGI n°02-MEF/SG/DGI/DLFC du 11 octobre 2019, articles 3 à 5 ; https://portal.impots.mg/textes/textes/2019-10-11--N-02-MEF.SG.DGI.DLFC-Ref-K49HU4-FFPKVG.pdf",ruleVersion:String(rule.id),effectiveFrom:String(rule.effective_from)},
    {code:"taxable_supplementary_pension",treatment:"fully_taxable",legalReference:"Loi n°2025-021, CGI article 01.03.02 ; https://cnlegis.gov.mg/uploads/L2025-021_VF.pdf",ruleVersion:String(rule.id),effectiveFrom:String(rule.effective_from)},
  ];
  const compensationItems:any[]=[{code:"base_salary",amount:baseSalary}];
  if(amounts.bonuses>0)compensationItems.push({code:"bonuses",amount:amounts.bonuses});
  if(amounts.overtime>0)compensationItems.push({code:"overtime",amount:amounts.overtime,specialTaxableAmount:overtimeTax.taxableAmount});
  if(amounts.other_earnings>0)compensationItems.push({code:otherEarningsCode,amount:amounts.other_earnings});
  if(amounts.taxable_supplementary_pension>0)compensationItems.push({code:"taxable_supplementary_pension",amount:amounts.taxable_supplementary_pension});
  const classified=classifyIrsaCompensation(compensationItems,[...legalRules,...configuredCompensationRules],String(run.period_end));
  const taxableCashCompensation=classified.details.filter(d=>d.code!=="taxable_supplementary_pension").reduce((sum,d)=>sum+d.taxableAmount,0);
  for (const key of ["cnaps_monthly_ceiling","health_monthly_ceiling","cnaps_employee_rate","cnaps_employer_rate","health_employee_rate","health_employer_rate","fmfp_employer_rate"] as const) {
    const value=Number(rule[key]);
    if (!Number.isFinite(value) || value < 0 || (key.endsWith("_rate") && value > 1)) throw new Error("Paramètre réglementaire invalide : "+key);
  }
  const irsaDeductionAuthorized = employee.irsa_deduction_authorized === true
    && Boolean(String(employee.irsa_deduction_authorization_reference || "").trim())
    && (!employee.irsa_deduction_authorized_from || String(employee.irsa_deduction_authorized_from) <= String(run.period_start))
    && (!employee.irsa_deduction_authorized_to || String(employee.irsa_deduction_authorized_to) >= String(run.period_end));
  const calculation = calculatePayrollAmounts({
    gross,
    irsaDeductionAuthorized,
    taxableCompensation: taxableCashCompensation,
    taxableSupplementaryPension: amounts.taxable_supplementary_pension,
    additionalEmployeePensionContribution: amounts.employee_supplementary_pension,
    dependants: Number(employee.irsa_dependants),
    rule: {
      cnaps_employee_rate: Number(rule.cnaps_employee_rate),
      cnaps_employer_rate: Number(rule.cnaps_employer_rate),
      health_employee_rate: Number(rule.health_employee_rate),
      health_employer_rate: Number(rule.health_employer_rate),
      fmfp_employer_rate: Number(rule.fmfp_employer_rate),
      cnaps_monthly_ceiling: Number(rule.cnaps_monthly_ceiling),
      health_monthly_ceiling: Number(rule.health_monthly_ceiling),
      irsa_health_deduction_rate: Number(rule.irsa_health_deduction_rate),
      irsa_pension_deduction_rate: Number(rule.irsa_pension_deduction_rate),
      irsa_brackets: rule.irsa_brackets as { up_to: number | null; rate: number }[],
      irsa_minimum: Number(rule.irsa_minimum),
      irsa_dependant_reduction: Number(rule.irsa_dependant_reduction),
      irsa_dependant_threshold: Number(rule.irsa_dependant_threshold),
    },
  });
  amounts.employee_social=calculation.employeeSocial;
  amounts.employee_health=calculation.employeeHealth;
  amounts.income_tax=calculation.incomeTax;
  amounts.employer_social=calculation.employerSocial;
  amounts.employer_health=calculation.employerHealth;
  if(calculation.netBeforeOtherDeductions-amounts.advances_recovered-amounts.other_deductions<0)throw new Error("Le net calculé serait négatif.");
  // Le FMFP est calculé côté Supabase à partir du référentiel validé et comptabilisé séparément.
  const fiscalSnapshot={
    schemaVersion:2,
    calculatedAt:new Date().toISOString(),
    periodEnd:String(run.period_end),
    payrollRuleSet:{id:rule.id,name:rule.name,effectiveFrom:rule.effective_from,effectiveTo:rule.effective_to,legalReference:rule.legal_reference,roundingPolicy:rule.rounding_policy,irsaBrackets:rule.irsa_brackets,irsaMinimum:rule.irsa_minimum,dependantReduction:rule.irsa_dependant_reduction,dependantThreshold:rule.irsa_dependant_threshold,healthDeductionRate:rule.irsa_health_deduction_rate,pensionDeductionRate:rule.irsa_pension_deduction_rate,compensationRules:[...legalRules,...configuredCompensationRules],overtimePremiumRules:rule.overtime_premium_rules||[]},
    employee:{id:employeeId,baseSalary,dependants:Number(employee.irsa_dependants)},
     irsaDeductionAuthorization:{authorized:irsaDeductionAuthorized,reference:employee.irsa_deduction_authorization_reference||null,validFrom:employee.irsa_deduction_authorized_from||null,validTo:employee.irsa_deduction_authorized_to||null,legalReference:"CGI Madagascar, article 01.03.11"},
    compensation:classified,
    overtime:{totalHours:overtimeHours,hourlyRate:overtimeHourlyRate,premiumRate:overtimePremiumPercent/100,additionalPremiums:overtimeAdditionalPremiums,isCadre:overtimeIsCadre,timeRecordReconciled:overtimeRecordReconciled,recordReference:overtimeRecordReference,category:overtimeCategory,priorMonthHours, ...overtimeTax},
    calculation:{gross:calculation.gross,taxableBase:calculation.taxableBase,taxableCompensation:calculation.taxableCompensation,employeeSocial:calculation.employeeSocial,employeeHealth:calculation.employeeHealth,deductibleHealth:calculation.deductibleHealth,deductiblePension:calculation.deductiblePension,irsaDeductionAuthorized:calculation.irsaDeductionAuthorized,incomeTax:calculation.incomeTax,employerSocial:calculation.employerSocial,employerHealth:calculation.employerHealth,employerFmfp:calculation.employerFmfp,netBeforeOtherDeductions:calculation.netBeforeOtherDeductions,employerCost:calculation.employerCost},
  };
  const { data:payslipId,error } = await ctx.supabase.rpc("create_payslip", {
    p_org: ctx.organizationId,
    p_run: String(fd.get("payroll_run_id") || ""),
    p_employee: String(fd.get("employee_id") || ""),
    p_bonuses: amounts.bonuses,
    p_overtime: amounts.overtime,
    p_other_earnings: amounts.other_earnings,
    p_taxable_supplementary_pension: amounts.taxable_supplementary_pension,
    p_employee_supplementary_pension: amounts.employee_supplementary_pension,
    p_taxable_compensation: calculation.taxableCompensation,
    p_fiscal_snapshot: fiscalSnapshot,
    p_employee_social: amounts.employee_social,
    p_employee_health: amounts.employee_health,
    p_income_tax: amounts.income_tax,
    p_advances_recovered: amounts.advances_recovered,
    p_other_deductions: amounts.other_deductions,
    p_employer_social: amounts.employer_social,
    p_employer_health: amounts.employer_health,
  });

  if (error) throw new Error(error.message);
  if(!payslipId)throw new Error("Le bulletin a été créé sans identifiant retourné.");
  revalidatePath("/paie");
}

async function validatePayslip(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payroll.manage");

  const { error } = await ctx.supabase.rpc("validate_payslip", {
    p_org: ctx.organizationId,
    p_payslip: String(fd.get("payslip_id") || ""),
  });

  if (error) {
    if (error.code === "23505") throw new Error("Cette validation comptable existe déjà. Actualise la page avant de réessayer.");
    throw new Error(error.message);
  }
  revalidatePath("/paie");
  revalidatePath("/comptabilite");
  revalidatePath("/dettes");
  revalidatePath("/dashboard");
}

async function payPayslip(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payroll.pay");

  const amount = Number(fd.get("amount") || 0);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Montant invalide.");

  const method = String(fd.get("method") || "bank_transfer");
  if (!["bank_transfer", "cash", "mobile_money", "cheque", "card", "other"].includes(method)) {
    throw new Error("Mode de paiement invalide.");
  }

  const requestKey = String(fd.get("idempotency_key") || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)) throw new Error("Cle de requete invalide.");
  const { error } = await ctx.supabase.rpc("lot2_record_payroll_payment_idempotent", {
    p_org: ctx.organizationId,
    p_payslip: String(fd.get("payslip_id") || ""),
    p_request_key: requestKey,
    p_account: String(fd.get("financial_account_id") || ""),
    p_amount: amount,
    p_method: method,
    p_date: String(fd.get("payment_date") || ""),
    p_reference: String(fd.get("reference") || "") || null,
  });

  if (error) {
    if (error.code === "23505") throw new Error("Un règlement identique est déjà enregistré. Vérifie les paiements avant de recommencer.");
    throw new Error(error.message);
  }
  revalidatePath("/paie");
  revalidatePath("/tresorerie");
  revalidatePath("/comptabilite");
  revalidatePath("/dashboard");
}

async function PayrollWorkspace({searchParams}:{searchParams:Promise<{draft?:string;draft_saved?:string}>}) {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "payroll.view");
  const { supabase, organizationId } = ctx;
  const [
    { data: org },
    { data: employeesData },
    { data: runsData },
    { data: slipsData },
    { data: accountsData },
    { data: variableDraftsData, error: draftsError },
  ] = await Promise.all([
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("employees").select("*").eq("organization_id", organizationId).order("last_name"),
    supabase
      .from("payroll_runs")
      .select("*")
      .eq("organization_id", organizationId)
      .order("period_end", { ascending: false }),
    supabase
      .from("payslips")
      .select("*,employees(first_name,last_name),payroll_runs(period_start,period_end)")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("financial_accounts")
      .select("id,name,type")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("name"),
    supabase.from("payroll_variable_drafts").select("*").eq("organization_id",organizationId).order("updated_at",{ascending:false}),
  ]);

  // Normaliser les collections Supabase avant leurs usages (filter/map/find).
  const employees = employeesData ?? [];
  const runs = runsData ?? [];
  const slips = slipsData ?? [];
  const accounts = accountsData ?? [];
  const variableDrafts = variableDraftsData ?? [];
  if(draftsError)throw new Error("Impossible de charger les brouillons : "+draftsError.message);
  const params=await searchParams;
  const selectedDraft=variableDrafts.find((d:any)=>d.id===params.draft);
  const c = org?.currency || "MGA";
  const editableRuns = runs.filter((r: any) => ["draft", "calculated", "review"].includes(r.status));
  const toValidate = slips.filter((slip: any) => slip.status === "calculated").length;
  const remainingToPay = slips.filter((slip: any) =>
    ["validated", "partially_paid"].includes(slip.status) &&
    Number(slip.net_pay || 0) > Number(slip.paid_amount || 0)
  ).length;
  const latestRun = runs[0];


  return (
    <>
      <div className="pageHead">
        <div>
          <p className="eyebrow">Personnel & rémunérations</p>
          <h1>Personnel & Paie</h1>
          <p>
            Le calcul, la validation comptable et le paiement sont séparés. Aucun taux fiscal ou social
            n'est codé en dur.
          </p>
        </div>
        <div className="actions"><Link className="button" href="/paie/parametres">Paramètres de paie - Madagascar</Link><Link className="button" href="/paie/veille-reglementaire">Veille réglementaire</Link></div>
      </div>

      {params.draft_saved==="1" && <div role="status" aria-live="polite" className="card section"><strong>Brouillon enregistré dans MAGNISA.</strong><p className="muted">Les montants sont conservés pour la période et le salarié sélectionnés. Aucun bulletin ni règlement n'a été créé.</p></div>}

      <section className="card section" aria-label="Situation de la paie">
        <h2>Suivi de la paie</h2>
        <div className="grid3">
          <div><span className="muted">Dernière période enregistrée</span><p><strong>{latestRun ? `${formatDateDisplay(latestRun.period_start)} au ${formatDateDisplay(latestRun.period_end)}` : "Aucune période"}</strong></p></div>
          <div><span className="muted">Bulletins calculés à valider</span><p><strong>{toValidate}</strong></p></div>
          <div><span className="muted">Bulletins avec solde à régler</span><p><strong>{remainingToPay}</strong></p></div>
        </div>
        <p className="muted">Indicateurs issus des données enregistrées. Les calculs définitifs restent soumis à la validation du référentiel réglementaire.</p>
      </section>

      <section className="card section" aria-label="Personnel">
        <div className="pageHead"><div><h2>Personnel</h2><p className="muted">{employees.length} salarié(s) enregistré(s) - {employees.filter((e:any)=>e.status==="active").length} actif(s).</p></div></div>
        {!employees.length ? <p className="muted">Aucun salarié enregistré. Utilisez le formulaire ci-dessous pour commencer.</p> :
        <div className="tableWrap"><table><thead><tr><th>Salarié</th><th>Réf. MAGNISA</th><th>Matricule saisi</th><th>Poste</th><th>Statut</th><th>Gestion</th></tr></thead><tbody>
          {employees.map((e:any)=><tr key={e.id}><td><strong>{e.first_name} {e.last_name}</strong></td><td><code>{e.magnisa_reference||"-"}</code></td><td>{e.employee_number||"Non renseigné"}</td><td>{e.job_title||"Non renseigné"}</td><td>{e.status==="active"?"Actif":e.status}</td><td>
            <FormDialog title={`IRSA - ${e.first_name} ${e.last_name}`} buttonLabel="Modifier IRSA"><div className="field"><p className="muted">Salaire de base : {<DisplayAmount amount={e.base_salary} sourceCurrency={c} />}. Personnes à charge : {e.irsa_dependants??0}.</p>
              <form action={updateEmployeeDependants} className="form"><input type="hidden" name="employee_id" value={e.id}/><label>Personnes à charge IRSA éligibles</label><input aria-label={`Personnes à charge de ${e.first_name} ${e.last_name}`} type="number" name="irsa_dependants" min="0" max="30" step="1" defaultValue={e.irsa_dependants??0} required/><label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" name="irsa_deduction_authorized" defaultChecked={e.irsa_deduction_authorized===true} style={{width:"auto"}}/> Notification écrite du service fiscal reçue et valide</label><label>Référence de la notification</label><input name="irsa_deduction_authorization_reference" defaultValue={e.irsa_deduction_authorization_reference||""} placeholder="N° de notification / référence DGI"/><div className="grid2"><div className="field"><label>Valable à partir du</label><input type="date" name="irsa_deduction_authorized_from" defaultValue={e.irsa_deduction_authorized_from||""}/></div><div className="field"><label>Valable jusqu'au</label><input type="date" name="irsa_deduction_authorized_to" defaultValue={e.irsa_deduction_authorized_to||""}/></div></div><p className="muted">Sans notification écrite couvrant toute la période de paie, les cotisations restent retenues mais ne sont pas déduites de l'assiette IRSA.</p><button className="button">Enregistrer</button></form>
            </div></FormDialog>
          </td></tr>)}
        </tbody></table></div>}
      </section>

      <div className="grid2">
        <div className="card">
          <FormDialog title="Ajouter un salarié" buttonLabel="Ajouter un salarié">
          <form action={createEmployee} className="form">
            <div className="grid2">
              <div className="field">
                <label>Prénom</label>
                <input name="first_name" required />
              </div>
              <div className="field">
                <label>Nom</label>
                <input name="last_name" required />
              </div>
              <div className="field">
                <label>Matricule</label>
                <input name="employee_number" />
              </div>
              <div className="field">
                <label>Poste</label>
                <input name="job_title" />
              </div>
              <div className="field">
                <label>Salaire de base</label>
                <input name="base_salary" type="number" min="0" step="0.01" required />
              </div>
              <div className="field">
                <label>Personnes à charge IRSA éligibles</label><input name="irsa_dependants" type="number" min="0" max="30" step="1" defaultValue="0" required /><small>Vérifier les justificatifs et l’attribution des allocations familiales.</small></div><div className="field"><label>Date d'embauche</label>
                <input name="hire_date" type="date" />
              </div>
              <div className="field">
                <label>E-mail</label>
                <input name="email" type="email" />
              </div>
              <ScopedBusinessAddressFields addressName="employee_address" defaultCountry="MG" required={false}/>
              <div className="field">
                <label>Mode de paiement</label>
                <select name="payment_method">
                  <option value="bank_transfer">Virement bancaire</option>
                  <option value="mobile_money">Mobile Money</option>
                  <option value="cash">Espèces</option>
                </select>
              </div>
            </div>
            <button className="button primary">Ajouter le salarié</button>
          </form></FormDialog>
        </div>

        <div className="card">
          <FormDialog title="Nouvelle période de paie" buttonLabel="Nouvelle période de paie">
          <form action={createRun} className="form">
            <div className="field">
              <label>Début</label>
              <input name="period_start" type="date" required />
            </div>
            <div className="field">
              <label>Fin</label>
              <input name="period_end" type="date" required />
            </div>
            <button className="button primary">Créer la période</button>
          </form>
          </FormDialog>
        </div>

      </div>
      <PayrollGrossPreview currency={c} employees={employees.filter((e:any)=>e.status==="active").map((e:any)=>({id:e.id,name:`${e.first_name} ${e.last_name}`,baseSalary:Number(e.base_salary)}))}/>

      <section className="card section" aria-label="Brouillons des éléments variables">
        <h2>Éléments variables - brouillons enregistrés</h2>
        <p className="muted">Enregistre les primes et retenues sans calcul de cotisations, sans bulletin définitif et sans écriture comptable.</p>
        {employees.some((e:any)=>e.status==="active") && editableRuns.length>0 ? <FormDialog title="Créer ou modifier un brouillon" buttonLabel="Créer ou modifier un brouillon">
        <form action={saveVariableDraft} className="form">
          <div className="grid2"><div className="field"><label>Salarié actif</label><select name="employee_id" required>{employees.filter((e:any)=>e.status==="active").map((e:any)=><option key={e.id} value={e.id}>{e.first_name} {e.last_name}</option>)}</select></div>
          <div className="field"><label>Période modifiable</label><select name="payroll_run_id" required>{editableRuns.map((r:any)=><option key={r.id} value={r.id}>{r.period_start} au {r.period_end}</option>)}</select></div></div>
          <div className="grid2"><MoneyInput name="bonuses" label="Primes"/><MoneyInput name="overtime" label="Heures supplémentaires"/><MoneyInput name="other_earnings" label="Autres gains"/><MoneyInput name="taxable_supplementary_pension" label="Retraite complémentaire patronale imposable"/><MoneyInput name="employee_supplementary_pension" label="Cotisation retraite complémentaire salariale"/><MoneyInput name="advances_recovered" label="Avances récupérées"/><MoneyInput name="other_deductions" label="Autres retenues"/></div>
          <button className="button primary">Enregistrer le brouillon</button>
        </form></FormDialog> : <p className="muted">Un salarié actif et une période modifiable sont nécessaires pour enregistrer un brouillon.</p>}
        {variableDrafts.length>0 && <div className="tableWrap"><table><thead><tr><th>Salarié</th><th>Période</th><th>Primes</th><th>Heures</th><th>Autres gains</th><th>Retraite patronale</th><th>Retraite salariale</th><th>Retenues et avances</th><th>Action</th></tr></thead><tbody>{variableDrafts.map((d:any)=>{
          const e=employees.find((x:any)=>x.id===d.employee_id);
          const r=runs.find((x:any)=>x.id===d.payroll_run_id);
          return <tr key={d.id}><td>{e?`${e.first_name} ${e.last_name}`:"Salarié indisponible"}</td><td>{r?`${r.period_start} au ${r.period_end}`:"Période indisponible"}</td><td>{<DisplayAmount amount={d.bonuses} sourceCurrency={c} />}</td><td>{<DisplayAmount amount={d.overtime} sourceCurrency={c} />}</td><td>{<DisplayAmount amount={d.other_earnings} sourceCurrency={c} />}</td><td>{<DisplayAmount amount={d.taxable_supplementary_pension} sourceCurrency={c} />}</td><td>{<DisplayAmount amount={d.employee_supplementary_pension} sourceCurrency={c} />}</td><td>{<DisplayAmount amount={Number(d.advances_recovered)+Number(d.other_deductions)} sourceCurrency={c} />}</td><td><Link href={`/paie?draft=${d.id}`}>Reprendre dans le calcul</Link></td></tr>;
        })}</tbody></table></div>}
      </section>

      <div className="section"><div className="card">
          <FormDialog title="Calcul d’un bulletin" buttonLabel="Calculer un bulletin">
          {employees.length === 0 || editableRuns.length === 0 ? (
            <p className="muted">Crée au moins un salarié et une période de paie modifiable.</p>
          ) : (
            <form action={createPayslip} className="form">
              <div className="field">
                <label>Salarié</label>
                <select name="employee_id" defaultValue={selectedDraft?.employee_id} required>
                  {employees
                    .filter((e: any) => e.status === "active")
                    .map((e: any) => (
                      <option key={e.id} value={e.id}>
                        {e.first_name} {e.last_name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="field">
                <label>Période</label>
                <select name="payroll_run_id" defaultValue={selectedDraft?.payroll_run_id} required>
                  {editableRuns.map((r: any) => (
                    <option key={r.id} value={r.id}>
                      {r.period_start} → {r.period_end}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid2">
                <MoneyInput name="bonuses" label="Primes" defaultAmount={selectedDraft?.bonuses} />
                <MoneyInput name="overtime" label="Heures supplémentaires" defaultAmount={selectedDraft?.overtime} />
                <div className="field"><label>Catégorie d’heures supplémentaires</label><select name="overtime_category"><option value="regular">Jour normal</option><option value="night">Nuit</option><option value="sunday">Dimanche</option><option value="holiday">Jour férié</option><option value="night_holiday">Nuit, dimanche ou jour férié</option></select></div><MoneyInput name="overtime_hours" label="Nombre d'heures supplémentaires" />
                <MoneyInput name="overtime_hourly_rate" label="Taux horaire normal (Ar)" />
                <MoneyInput name="overtime_premium_percent" label="Majoration (%)" />
                <MoneyInput name="overtime_additional_premiums" label="Primes additionnelles exclues de l'exonération (Ar)" />
                <div className="field"><label><input type="checkbox" name="overtime_is_cadre"/> Salarié cadre</label></div>
                <div className="field"><label><input type="checkbox" name="overtime_record_reconciled"/> Relevé mensuel rapproché et vérifié</label></div>
                <div className="field"><label>Référence du relevé / justificatif</label><input name="overtime_record_reference" maxLength={200}/></div>
                <MoneyInput name="other_earnings" label="Autres gains" defaultAmount={selectedDraft?.other_earnings} /><OtherEarningsTypeField />
                <MoneyInput name="taxable_supplementary_pension" label="Retraite complémentaire patronale imposable" defaultAmount={selectedDraft?.taxable_supplementary_pension} /><MoneyInput name="employee_supplementary_pension" label="Cotisation retraite complémentaire salariale" defaultAmount={selectedDraft?.employee_supplementary_pension} />
                <MoneyInput name="advances_recovered" label="Avances récupérées" defaultAmount={selectedDraft?.advances_recovered} />
                <MoneyInput name="other_deductions" label="Autres retenues" defaultAmount={selectedDraft?.other_deductions} />
              </div>
              <p className="muted">CNaPS, santé et IRSA sont calculés automatiquement selon le référentiel validé. Le calcul est refusé si les règles réglementaires sont incomplètes. Les primes et heures restent variables.</p><button className="button primary">Calculer le bulletin</button>
            </form>
          )}
          </FormDialog>
        </div>
      </div>

      <div className="section">
        <h2>Bulletins</h2>
        {slips.length === 0 ? (
          <EmptyState
            title="Aucun bulletin"
            description="Les bulletins calculés apparaîtront ici avec leur net à payer et leur état de règlement."
          />
        ) : (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Salarié</th>
                  <th>Période</th>
                  <th>Brut</th>
                  <th>Net</th>
                  <th>Payé</th>
                  <th>Statut</th>
                  <th>Document</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {slips.map((s: any) => {
                  const remaining = Math.max(0, Number(s.net_pay) - Number(s.paid_amount));
                  return (
                    <tr key={s.id}>
                      <td>
                        {s.employees?.first_name} {s.employees?.last_name}
                      </td>
                      <td>
                        {s.payroll_runs?.period_start} → {s.payroll_runs?.period_end}
                      </td>
                      <td>{<DisplayAmount amount={Number(s.gross_pay)} sourceCurrency={c} />}</td>
                      <td>
                        <b>{<DisplayAmount amount={Number(s.net_pay)} sourceCurrency={c} />}</b>
                      </td>
                      <td>{<DisplayAmount amount={Number(s.paid_amount)} sourceCurrency={c} />}</td>
                      <td>
                        <span className="badge">{s.status}</span>
                      </td>
                      <td className="right"><Link className="button" href={`/paie/bulletins/${s.id}`}>Ouvrir le bulletin</Link></td><td className="right">
                        {s.status === "calculated" ? (
                          <FormDialog title={`Valider le bulletin ${s.employees?.first_name || ""} ${s.employees?.last_name || ""}`} buttonLabel="Valider & comptabiliser">
                            <form action={validatePayslip}>
                              <input type="hidden" name="payslip_id" value={s.id} />
                              <p className="muted">Cette action valide le bulletin et déclenche sa comptabilisation.</p>
                              <button className="button primary">Valider & comptabiliser</button>
                            </form>
                          </FormDialog>
                        ) : ["validated", "partially_paid"].includes(s.status) &&
                          remaining > 0 &&
                          accounts.length > 0 ? (
                          <FormDialog title={`Régler le bulletin ${s.employees?.first_name || ""} ${s.employees?.last_name || ""}`} buttonLabel="Régler le bulletin">
                          <form action={payPayslip} style={{ display: "grid", gap: 10 }}>
                            <input type="hidden" name="payslip_id" value={s.id} />
                            <input type="hidden" name="idempotency_key" value={randomUUID()} />
                            <input type="date" name="payment_date" required />
                            <select name="financial_account_id" required>
                              {accounts.map((a: any) => (
                                <option key={a.id} value={a.id}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                            <select name="method" defaultValue="bank_transfer">
                              <option value="bank_transfer">Virement</option>
                              <option value="cash">Espèces</option>
                              <option value="mobile_money">Mobile Money</option>
                              <option value="cheque">Chèque</option>
                              <option value="card">Carte</option>
                              <option value="other">Autre</option>
                            </select>
                            <div style={{ display: "flex", gap: 6 }}>
                              <input
                                name="amount"
                                type="number"
                                step="0.01"
                                min="0.01"
                                max={remaining}
                                defaultValue={remaining}
                                required
                              />
                              <input name="reference" placeholder="Référence" />
                              <button className="button primary">Payer</button>
                            </div>
                          </form>
                          </FormDialog>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

      </div>
      <section className="card section" aria-label="Mode préparation de la paie">
        <h2>Mode préparation - sans validation fiscale</h2>
        <p>Tu peux créer les salariés, mettre à jour leurs personnes à charge et préparer les périodes de paie dès maintenant. Ces données sont enregistrées sans créer de bulletin validé, d'écriture comptable ou de paiement.</p>
        <p><strong>À distinguer :</strong> les primes, indemnités et retenues saisies dans « Calculer un bulletin » ne sont pas enregistrées si aucun référentiel réglementaire validé ne couvre la période. Le calcul définitif reste protégé.</p>
        <p><Link href="/paie/parametres">Compléter les paramètres réglementaires lorsque les justificatifs sont disponibles</Link></p>
      </section>
    </>
  );
}

function MoneyInput({ name, label, defaultAmount = 0 }: { name: string; label: string; defaultAmount?: number | string }) {
  return (
    <div className="field">
      <label>{label}</label>
      <input name={name} type="number" min="0" step="0.01" defaultValue={defaultAmount} />
    </div>
  );
}


export default function PayrollPage(props: any) { return <ProgressiveModuleBoundary title="Paie" description="Chargement progressif de l’espace Paie."><PayrollWorkspace {...props} /></ProgressiveModuleBoundary>; }
