import { FormDialog } from "@/components/form-dialog";
import { createHash, randomUUID } from "node:crypto";
import { recordInternalTransferDebit, confirmInternalTransferCredit } from "@/server/actions/core";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { createAdminClient } from "@/lib/supabase/admin";
import {assertPermission, hasPermission, requirePermission } from "@/lib/permissions";
import { EmptyState } from "@/components/empty-state";
import { money } from "@/lib/money";
import { TreasuryAccountDialog } from "@/components/treasury-account-dialog";
import { TreasuryNavigation } from "@/components/treasury-navigation";
import { TreasuryDashboardChart } from "@/components/treasury-dashboard-chart";
import { InternalTransferForm } from "@/components/internal-transfer-form";
import { TreasuryBankStatementImport } from "@/components/treasury-bank-statement-import";
import { applyBankStatementLineCorrections, parseBankStatementCsv, parseBankStatementDate, validateBankStatementBalances } from "@/lib/treasury/bank-statement-csv";
import { parseBankStatementXlsx } from "@/lib/treasury/bank-statement-xlsx";
import { parseBankStatementDocumentServer } from "@/lib/treasury/bank-statement-document-server";
import { buildTreasuryForecastProjection } from "@/lib/treasury/forecast-projection";
import { groupActiveTreasuryBalancesByCurrency, sumActiveTreasuryBalancesForCurrency, treasuryAccountCurrency } from "@/lib/treasury/currency-aggregation";
import treasuryStyles from "./treasury-responsive.module.css";

async function createAccount(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.transfer");

  const type = String(fd.get("type") || "");
  if (!["bank", "cash", "mobile_money", "cheque_clearing", "other"].includes(type)) throw new Error("Type de compte invalide.");
  const field = (key: string) => String(fd.get(key) || "").trim();
  const currency = field("currency").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Code devise invalide : trois lettres ISO 4217 sont requises.");
  if(type==="mobile_money" && currency!=="MGA") throw new Error("Les comptes Mobile Money malgaches doivent être libellés en MGA.");
  let name = field("name");
  const details: Record<string, string> = { currency };
  if (type === "mobile_money") {
    const service = field("service");
    if (!["MVola", "Orange Money", "Airtel Money"].includes(service)) throw new Error("Service Mobile Money invalide.");
    const operator = service === "MVola" ? "Yas" : service === "Orange Money" ? "Orange" : "Airtel";
    const phone = field("phone").replace(/[ .-]/g, "");
    if (!/^\+261\d{9}$/.test(phone)) throw new Error("Numéro Mobile Money invalide (format +261XXXXXXXXX).");
    const accountType = field("account_category");
    if (!["personal", "business", "merchant"].includes(accountType)) throw new Error("Type de compte Mobile Money invalide.");
    name = service;
    Object.assign(details, { service, operator, phone, account_type: accountType });
  } else if (type === "bank") {
    const accountKind = field("account_kind");
    if (!["bank", "microfinance"].includes(accountKind)) throw new Error("Catégorie d'établissement invalide.");
    const institutionId = field("institution_id");
    const manual = institutionId === "manual";
    let institutionName = manual ? field("other_bank") : "";
    let institutionCategory = manual ? accountKind : "";
    let institutionLocation: { id: string; branch_name: string; city: string; region: string | null; address: string | null } | null = null;
    if (institutionId && !manual) {
      const { data: institution, error: institutionError } = await ctx.supabase.from("financial_institutions")
        .select("id,display_name,category").eq("id",institutionId).eq("country_code","MG").eq("is_active",true)
        .or(`organization_id.is.null,organization_id.eq.${ctx.organizationId}`).maybeSingle();
      if (institutionError || !institution) throw new Error("Établissement financier invalide ou indisponible.");
      if(!["bank","microfinance"].includes(institution.category)||institution.category!==accountKind) throw new Error("La catégorie de l'établissement ne correspond pas au type de compte sélectionné.");
      institutionName = institution.display_name;
      institutionCategory = institution.category;
      const locationId = field("location_id");
      if (locationId) {
        const { data: location, error: locationError } = await ctx.supabase.from("financial_institution_locations")
          .select("id,branch_name,city,region,address").eq("id",locationId).eq("institution_id",institution.id).eq("is_active",true)
          .or(`organization_id.is.null,organization_id.eq.${ctx.organizationId}`).maybeSingle();
        if (locationError || !location) throw new Error("Agence ou point de service invalide pour cet établissement.");
        institutionLocation = location;
      }
    }
    const bank = institutionName.trim();
    const bankType = field("bank_type"), holder = field("holder"), accountNumber = field("account_number");
    if (!bank || !holder || !accountNumber || !["current", "savings", "term", "other"].includes(bankType)) throw new Error("Informations bancaires incomplètes.");
    if (!manual && !institutionId) throw new Error("Sélectionne une banque ou une institution de microfinance.");
    name = bank;
    Object.assign(details, { bank, institution_id: manual ? "" : institutionId, institution_category: institutionCategory, institution_name: bank, location_id: institutionLocation?.id ?? "", location_label: institutionLocation ? [institutionLocation.branch_name, institutionLocation.city, institutionLocation.region, institutionLocation.address].filter(Boolean).join(" · ") : "", bank_type: bankType, holder, account_number: accountNumber, branch: institutionLocation?.branch_name || field("branch"), address: field("bank_address"), rib: field("rib"), description: field("description") });
  } else if (type === "cash") {
    if (!name || !field("responsible") || !["main", "secondary", "petty", "sales", "other"].includes(field("cash_type"))) throw new Error("Informations de caisse incomplètes.");
    Object.assign(details, { cash_type: field("cash_type"), responsible: field("responsible"), location: field("location"), description: field("description") });
  } else if (type === "cheque_clearing") {
    if (!name || !["clients", "other", "all"].includes(field("cheque_category"))) throw new Error("Informations de chèques incomplètes.");
    Object.assign(details, { category: field("cheque_category"), responsible: field("responsible"), description: field("description") });
  } else {
    if (!name) throw new Error("Le nom de l'autre compte est obligatoire.");
    Object.assign(details, { description: field("description") });
  }
  const { error } = await ctx.supabase.rpc("create_financial_account_detailed", { p_org: ctx.organizationId, p_type: type, p_name: name, p_details: details });
  if (error) throw new Error(error.message);
  revalidatePath("/tresorerie");
  revalidatePath("/dashboard");
}

async function importBankStatement(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  await assertPermission(ctx, "treasury.reconcile");
  const accountId = String(fd.get("account_id") || "");
  const reference = String(fd.get("reference") || "").trim();
  const periodStart = String(fd.get("period_start") || "");
  const periodEnd = String(fd.get("period_end") || "");
  const currency = String(fd.get("currency") || "").trim().toUpperCase();
  const openingBalanceRaw = fd.get("opening_balance");
  const closingBalanceRaw = fd.get("closing_balance");
  if (typeof openingBalanceRaw !== "string" || openingBalanceRaw.trim() === "" || typeof closingBalanceRaw !== "string" || closingBalanceRaw.trim() === "") {
    throw new Error("Les soldes initial et final sont obligatoires.");
  }
  const openingBalance = Number(openingBalanceRaw);
  const closingBalance = Number(closingBalanceRaw);
  const file = fd.get("statement_file");
  const fileName = file instanceof File ? file.name.toLowerCase() : "";
  const isCsv = fileName.endsWith(".csv");
  const isXlsx = fileName.endsWith(".xlsx");
  const isPdf = fileName.endsWith(".pdf");
  const isImage = /\.(png|jpe?g)$/.test(fileName);
  const isDocument = isPdf || isImage;
  if (!(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024 || (!isCsv && !isXlsx && !isDocument)) {
    throw new Error("Fichier CSV, XLSX, PDF ou image invalide, ou supérieur à 10 Mo.");
  }
  if (!accountId || !reference || !/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd) || periodStart > periodEnd) {
    throw new Error("Les informations du relevé sont incomplètes ou invalides.");
  }
  if (parseBankStatementDate(periodStart) !== periodStart || parseBankStatementDate(periodEnd) !== periodEnd) {
    throw new Error("Les dates de début et de fin du relevé doivent être des dates calendaires valides.");
  }
  if (!Number.isFinite(openingBalance) || !Number.isFinite(closingBalance) || Math.round(openingBalance * 100) !== openingBalance * 100 || Math.round(closingBalance * 100) !== closingBalance * 100) {
    throw new Error("Les soldes du relevé doivent être renseignés avec deux décimales maximum.");
  }
  const { data: account, error: accountError } = await ctx.supabase
    .from("financial_accounts").select("id,type,details,is_active")
    .eq("id", accountId).eq("organization_id", ctx.organizationId).maybeSingle();
  if (accountError || !account || !account.is_active || !["bank", "mobile_money"].includes(account.type)) {
    throw new Error("Compte bancaire ou Mobile Money actif introuvable.");
  }
  const accountCurrency = String(account.details?.currency || "MGA").toUpperCase();
  if (currency !== accountCurrency) throw new Error("La devise du relevé ne correspond pas à celle du compte.");

  const bytes = Buffer.from(await file.arrayBuffer());
  let sourceLines;
  if (isXlsx) {
    sourceLines = parseBankStatementXlsx(bytes).lines;
  } else if (isDocument) {
    if (fd.get("document_review_confirmed") !== "true") {
      throw new Error("La revue humaine du document est obligatoire avant l'import.");
    }
    const { data: authData, error: authError } = await ctx.supabase.auth.getUser();
    if (authError || !authData.user) throw new Error("Utilisateur authentifié introuvable pour tracer la revue du relevé.");
    const extension = isPdf ? "pdf" : fileName.endsWith(".png") ? "png" : "jpg";
    const result = await parseBankStatementDocumentServer(bytes, extension);
    const documentReviewedAt = new Date().toISOString();
    sourceLines = result.lines.map((line) => ({
      ...line,
      raw_data: {
        ...line.raw_data,
        extraction_method: result.extraction,
        source_format: extension,
        extraction_pages: result.pages,
        extraction_confidence: result.confidence,
        human_review_confirmed: true,
        human_reviewed_by: authData.user.id,
        human_reviewed_at: documentReviewedAt,
      },
    }));
  } else {
    let source: string;
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new Error("Le fichier CSV doit être encodé en UTF-8 valide."); }
    if (source.includes("\u0000")) throw new Error("Le fichier contient des caractères binaires incompatibles avec un CSV.");
    sourceLines = parseBankStatementCsv(source, { start: periodStart, end: periodEnd }).lines;
  }
  if (sourceLines.some((line) => line.transaction_date < periodStart || line.transaction_date > periodEnd ||
      (line.value_date && (line.value_date < periodStart || line.value_date > periodEnd)))) {
    throw new Error("Une date du relevé est hors de la période déclarée.");
  }
  const correctionsRaw = fd.get("corrected_lines");
  if (typeof correctionsRaw !== "string" || !correctionsRaw) {
    throw new Error("La vérification des lignes du relevé est obligatoire avant l'enregistrement.");
  }
  const lines = applyBankStatementLineCorrections(
    sourceLines,
    correctionsRaw,
    { start: periodStart, end: periodEnd },
  );
  // Recompute all financial invariants from the server-parsed source plus
  // explicit user corrections; never trust client totals or balances.
  validateBankStatementBalances(lines, openingBalance, closingBalance);
  const linesPayloadBytes = Buffer.byteLength(JSON.stringify(lines), "utf8");
  if (linesPayloadBytes > 4 * 1024 * 1024) {
    throw new Error("Les données extraites dépassent la limite sécurisée de traitement. Réduis les colonnes ou importe le relevé par période.");
  }
  const fileSha256 = createHash("sha256").update(bytes).digest("hex");
  const extension = isXlsx ? "xlsx" : isPdf ? "pdf" : fileName.endsWith(".png") ? "png" : isImage ? "jpg" : "csv";
  const contentType = isXlsx ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : isPdf ? "application/pdf" : extension === "png" ? "image/png" : extension === "jpg" ? "image/jpeg" : "text/csv";
  const filePath = `${ctx.organizationId}/${accountId}/${fileSha256}.${extension}`;
  const { data: existingStatement, error: existingStatementError } = await ctx.supabase
    .from("financial_bank_statements")
    .select("id,statement_reference")
    .eq("organization_id", ctx.organizationId)
    .eq("financial_account_id", accountId)
    .eq("file_sha256", fileSha256)
    .maybeSingle();
  if (existingStatementError) throw new Error("Impossible de vérifier si ce relevé a déjà été importé.");
  if (existingStatement) {
    throw new Error(`Ce fichier est déjà enregistré sous le relevé ${existingStatement.statement_reference}. Aucun doublon ni remplacement silencieux n'a été effectué.`);
  }
  const { data: existingFile, error: listError } = await ctx.supabase.storage
    .from("financial-bank-statements").list(`${ctx.organizationId}/${accountId}`, { search: `${fileSha256}.${extension}`, limit: 5 });
  if (listError) throw new Error("Impossible de vérifier le stockage privé du relevé.");
  const fileAlreadyStored = (existingFile || []).some((item: any) => item.name === `${fileSha256}.${extension}`);
  let uploadedInThisRequest = false;
  if (!fileAlreadyStored) {
    const { error: uploadError } = await ctx.supabase.storage.from("financial-bank-statements")
      .upload(filePath, bytes, { contentType, upsert: false });
    if (uploadError) throw new Error("Téléversement du relevé impossible : " + uploadError.message);
    uploadedInThisRequest = true;
  }
  const { data: importActor, error: importActorError } = await ctx.supabase.auth.getUser();
  if (importActorError || !importActor.user) {
    throw new Error("Utilisateur authentifié introuvable pour sécuriser l'import du relevé.");
  }
  // The import RPC is service-role only: authenticated clients cannot bypass
  // the server-side extraction by submitting forged JSON lines directly.
  const { error: importError } = await createAdminClient().rpc("create_financial_bank_statement", {
    p_actor_id: importActor.user.id,
    p_org: ctx.organizationId, p_account: accountId, p_reference: reference,
    p_period_start: periodStart, p_period_end: periodEnd, p_currency: currency,
    p_opening_balance: openingBalance, p_closing_balance: closingBalance,
    p_file_path: filePath, p_file_sha256: fileSha256, p_lines: lines,
  });
  if (importError) {
    // Storage and Postgres do not share a transaction. Remove only an object
    // uploaded by this request; never remove a pre-existing evidence file.
    if (uploadedInThisRequest) {
      try {
        const { error: cleanupError } = await createAdminClient().storage
          .from("financial-bank-statements").remove([filePath]);
        if (cleanupError) throw cleanupError;
      } catch (cleanupError) {
        console.error("Treasury statement orphan cleanup failed", {
          organizationId: ctx.organizationId,
          accountId,
          fileSha256,
          error: cleanupError instanceof Error ? cleanupError.message : "Unknown cleanup error",
        });
      }
    }
    throw new Error(importError.message);
  }
  revalidatePath("/tresorerie");
}

async function loadBankStatementDetails(statementId: string) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  if (!statementId) throw new Error("Relevé bancaire obligatoire.");
  const { data: statement, error: statementError } = await ctx.supabase
    .from("financial_bank_statements")
    .select("id,financial_account_id,period_start,period_end")
    .eq("organization_id", ctx.organizationId)
    .eq("id", statementId)
    .single();
  if (statementError || !statement) throw new Error("Relevé introuvable ou accès non autorisé.");
  const [{ data: lines, error: linesError }, { data: candidates, error: candidatesError }] = await Promise.all([
    ctx.supabase.from("financial_bank_statement_lines")
      .select("id,statement_id,line_number,transaction_date,value_date,description,reference,amount,running_balance,external_id,match_status,matched_transaction_id,raw_data")
      .eq("organization_id", ctx.organizationId)
      .eq("statement_id", statement.id)
      .order("line_number", { ascending: true })
      .limit(5000),
    ctx.supabase.from("financial_transactions")
      .select("id,financial_account_id,transaction_date,amount,description,reference,magnisa_reference")
      .eq("organization_id", ctx.organizationId)
      .eq("financial_account_id", statement.financial_account_id)
      .gte("transaction_date", statement.period_start)
      .lte("transaction_date", statement.period_end)
      .order("transaction_date", { ascending: false })
      .limit(2000),
  ]);
  if (linesError) throw new Error("Impossible de charger les lignes de ce relevé.");
  if (candidatesError) throw new Error("Impossible de charger les mouvements de la période du relevé.");
  return { lines: lines ?? [], transactions: candidates ?? [] };
}

async function matchBankStatementLine(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.reconcile");
  const lineId = String(fd.get("line_id") || "");
  const transactionId = String(fd.get("transaction_id") || "");
  if (!lineId || !transactionId) throw new Error("Ligne et mouvement obligatoires.");
  const { error } = await ctx.supabase.rpc("match_financial_bank_statement_line", {
    p_org: ctx.organizationId, p_line: lineId, p_transaction: transactionId,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/tresorerie");
}

async function ignoreBankStatementLine(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.reconcile");
  const lineId = String(fd.get("line_id") || "");
  const reason = String(fd.get("reason") || "").trim();
  if (!lineId || reason.length < 8) throw new Error("Une justification d’au moins 8 caractères est obligatoire.");
  const { error } = await ctx.supabase.rpc("ignore_financial_bank_statement_line", {
    p_org: ctx.organizationId, p_line: lineId, p_reason: reason,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/tresorerie");
}

async function finalizeBankStatement(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.reconcile");
  const statementId = String(fd.get("statement_id") || "");
  if (!statementId) throw new Error("Relevé bancaire obligatoire.");
  const { error } = await ctx.supabase.rpc("finalize_financial_bank_statement", {
    p_org: ctx.organizationId, p_statement: statementId,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/tresorerie");
}

export default async function Treasury(){const ctx=await requireOrganization();await requirePermission(ctx,"treasury.view");const canReconcile=await hasPermission(ctx,"treasury.reconcile");const {supabase,organizationId}=ctx;
  const [{ data: accountsData, error: accountsError }, { data: org }, {data:transactionsData, error:transactionsError},{data:reconciliationsData, error:reconciliationsError},{data:internalTransfersData, error:internalTransfersError},{data:institutionsData,error:institutionsError},{data:locationsData,error:locationsError},{data:forecastData,error:forecastError},{data:bankStatementsData,error:bankStatementsError}] = await Promise.all([
    supabase
      .from("financial_accounts")
      .select("id,name,type,balance,is_active,mvola_account_category,details,magnisa_reference")
      .eq("organization_id", organizationId)
      .order("name"),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("financial_transactions").select("id,magnisa_reference,financial_account_id,transaction_date,amount,kind,source_type,description,reference").eq("organization_id",organizationId).order("transaction_date",{ascending:false}).limit(100),
    supabase.from("magnisa_account_reconciliation").select("financial_account_id,name,balance,movements_sum,balance_difference,reconciliation_status").eq("organization_id",organizationId),
    supabase.from("magnisa_internal_transfers").select("id,magnisa_reference,source_account_id,destination_account_id,transfer_date,received_date,source_debit,destination_credit,operator_fee,source_reference,destination_reference,status").eq("organization_id",organizationId).order("transfer_date",{ascending:false}).limit(100),
    supabase.from("financial_institutions").select("id,display_name,category,verification_status").eq("country_code","MG").eq("is_active",true).or(`organization_id.is.null,organization_id.eq.${organizationId}`).order("display_name"),
    supabase.from("financial_institution_locations").select("id,institution_id,branch_name,city,region,address,verification_status").eq("is_active",true).or(`organization_id.is.null,organization_id.eq.${organizationId}`).order("city").order("branch_name"),
    supabase.rpc("get_treasury_forecast",{p_org:organizationId,p_horizon_days:90}),
    supabase.from("financial_bank_statements").select("id,financial_account_id,statement_reference,period_start,period_end,currency,opening_balance,closing_balance,status,imported_at").eq("organization_id",organizationId).order("imported_at",{ascending:false}).limit(100),
  ]);
  // PostgREST returns data:null on a query error; a default value in destructuring
  // only handles undefined. Never crash the whole treasury page on an unavailable
  // optional transfer/reconciliation view, nor pretend the data were genuinely empty.
  const accounts=accountsData??[];
  const transactions=transactionsData??[];
  const reconciliations=reconciliationsData??[];
  const internalTransfers=internalTransfersData??[];
  if(accountsError||transactionsError) {
    console.error("[tresorerie] Required query failed", accountsError?.code, transactionsError?.code);
    throw new Error("Les comptes ou mouvements de trésorerie ne peuvent pas être chargés.");
  }
  if(reconciliationsError) console.error("[tresorerie] Reconciliation query failed", reconciliationsError.code, reconciliationsError.message);
  if(institutionsError) console.error("[tresorerie] Institution catalog query failed", institutionsError.code, institutionsError.message);
  if(locationsError) console.error("[tresorerie] Institution location catalog query failed", locationsError.code, locationsError.message);
  if(forecastError) console.error("[tresorerie] Forecast query failed", forecastError.code, forecastError.message);
  if(bankStatementsError) console.error("[tresorerie] Bank statements query failed", bankStatementsError.code, bankStatementsError.message);
  if(internalTransfersError) console.error("[tresorerie] Transfer query failed", internalTransfersError.code, internalTransfersError.message);

  const organizationCurrency = org?.currency || "MGA";
  const accountCurrency = (account:any) => treasuryAccountCurrency(account, organizationCurrency);
  const transactionCurrency = (transaction:any) => accountCurrency(accounts.find((account:any)=>account.id===transaction.financial_account_id));
  const totalsByCurrency = (items:any[]) => {
    const totals:Record<string,number> = {};
    for(const item of items){const currency=transactionCurrency(item);totals[currency]=(totals[currency]||0)+Number(item.amount||0);}
    return Object.entries(totals).sort(([a],[b])=>a.localeCompare(b));
  };
  const comparableTransactions = transactions.filter((t:any) => {
    const account = accounts.find((a:any) => a.id === t.financial_account_id);
    return String(account?.details?.currency || organizationCurrency) === organizationCurrency;
  });
  const isTransferMovement = (t:any) => t.source_type === "transfer" || String(t.kind || "").startsWith("transfer_");
  const dashboardFlowTransactions = comparableTransactions.filter((transaction:any) => !isTransferMovement(transaction));
  const dashboardTrendMap = new Map<string, { label: string; inflows: number; outflows: number }>();
  for (const transaction of dashboardFlowTransactions) {
    const date = String(transaction.transaction_date || "");
    if (!date) continue;
    const point = dashboardTrendMap.get(date) ?? { label: date.slice(5), inflows: 0, outflows: 0 };
    const amount = Number(transaction.amount) || 0;
    if (amount > 0) point.inflows += amount;
    if (amount < 0) point.outflows += Math.abs(amount);
    dashboardTrendMap.set(date, point);
  }
  const dashboardTrend = [...dashboardTrendMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([, point]) => point);
  const dashboardActivity = transactions.slice(0, 5).map((transaction:any) => ({
    id: transaction.id,
    date: transaction.transaction_date,
    description: transaction.description || transaction.reference || transaction.kind || "Mouvement",
    reference: transaction.magnisa_reference || "",
    amount: Number(transaction.amount) || 0,
    currency: transactionCurrency(transaction),
  }));
  const receiptTransactions = transactions.filter((t:any) => Number(t.amount) > 0 && !isTransferMovement(t));
  const disbursementTransactions = transactions.filter((t:any) => Number(t.amount) < 0 && !isTransferMovement(t));
  const forecast = forecastData as any;
  const forecastSources = forecast?.sources ?? {};
  const forecastReceivables = Array.isArray(forecast?.receivables) ? forecast.receivables : [];
  const forecastSupplierPayables = Array.isArray(forecast?.supplier_payables) ? forecast.supplier_payables : [];
  const forecastLoanInstallments = Array.isArray(forecast?.loan_installments) ? forecast.loan_installments : [];
  const forecastPayroll = Array.isArray(forecast?.payroll_to_schedule) ? forecast.payroll_to_schedule : [];
  const forecastCurrency = forecast?.currency || organizationCurrency;
  const forecastInflows = forecastReceivables.reduce((sum:number,item:any)=>sum+Number(item.amount||0),0);
  const forecastOutflows = [...forecastSupplierPayables,...forecastLoanInstallments].reduce((sum:number,item:any)=>sum+Number(item.amount||0),0);
  const forecastPayrollTotal = forecastPayroll.reduce((sum:number,item:any)=>sum+Number(item.amount||0),0);
  const forecastOpeningBalance = sumActiveTreasuryBalancesForCurrency(accounts, forecastCurrency, organizationCurrency);
  const forecastProjection = forecast?.as_of_date ? buildTreasuryForecastProjection({
    asOfDate: forecast.as_of_date,
    openingBalance: forecastOpeningBalance,
    currency: forecastCurrency,
    receivables: forecastReceivables,
    supplierPayables: forecastSupplierPayables,
    loanInstallments: forecastLoanInstallments,
    unscheduled: forecastPayroll,
  }) : null;
  const accountBalancesByCurrency = groupActiveTreasuryBalancesByCurrency(accounts, organizationCurrency);
  const renderTransactionTable = (items:any[],emptyTitle:string,emptyDescription:string) => !items.length
    ? <EmptyState title={emptyTitle} description={emptyDescription}/>
    : <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Date</th><th>Réf. MAGNISA</th><th>Compte</th><th>Opération</th><th>Référence source</th><th>Montant</th></tr></thead><tbody>
        {items.map((t:any)=><tr key={t.id}><td data-label="Date">{t.transaction_date}</td><td data-label="Réf. MAGNISA"><code>{t.magnisa_reference||"-"}</code></td><td data-label="Compte">{accounts.find((a:any)=>a.id===t.financial_account_id)?.name||"Compte indisponible"}</td><td data-label="Opération">{t.description||t.kind}</td><td data-label="Référence source">{t.reference||"-"}</td><td data-label="Montant">{money(t.amount,transactionCurrency(t))}</td></tr>)}
      </tbody></table></div>;
  const renderForecastTable = (items:any[],emptyDescription:string) => !items.length
    ? <EmptyState title="Aucune échéance" description={emptyDescription}/>
    : <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Échéance</th><th>Référence</th><th>État</th><th>Montant</th></tr></thead><tbody>
        {items.map((item:any,index:number)=><tr key={`${item.source}-${item.reference}-${index}`}><td data-label="Échéance">{item.due_date||"À planifier"}</td><td data-label="Référence">{item.reference||item.source}</td><td data-label="État">{item.due_state==="overdue"?"En retard":item.due_state==="unscheduled"?"Sans date":"À venir"}</td><td data-label="Montant">{money(item.amount,forecastCurrency)}</td></tr>)}
      </tbody></table></div>;

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>TRÉSORERIE</h1>
        </div>
      </div>

      <TreasuryNavigation
        activities={<div className={treasuryStyles.activitySummary}>
          {!dashboardActivity.length ? <p className="muted">Aucun mouvement réel enregistré.</p> : <table className={treasuryStyles.activityTable}><thead><tr><th>Date</th><th>Opération</th><th>Montant</th></tr></thead><tbody>{dashboardActivity.map((item:any)=><tr key={item.id}><td data-label="Date">{item.date}</td><td data-label="Opération"><span>{item.description}</span>{item.reference&&<small>{item.reference}</small>}</td><td data-label="Montant">{money(item.amount,item.currency)}</td></tr>)}</tbody></table>}
        </div>}
        dashboard={<section className="section">
          <TreasuryDashboardChart
            active={accounts.filter((a:any)=>a.is_active).length}
            total={accounts.length}
            balance={sumActiveTreasuryBalancesForCurrency(accounts, organizationCurrency, organizationCurrency)}
            inflows={dashboardFlowTransactions.reduce((sum:any,t:any)=>sum+Math.max(0,Number(t.amount)||0),0)}
            outflows={dashboardFlowTransactions.reduce((sum:any,t:any)=>sum+Math.max(0,-(Number(t.amount)||0)),0)}
            currency={organizationCurrency}
            trend={dashboardTrend}
            activity={[]}
          />
        </section>}
        accounts={<section className="section">
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap",marginBottom:16}}>
            
            <TreasuryAccountDialog createAccount={createAccount} institutions={institutionsData??[]} locations={locationsData??[]} />
          </div>
          {!accounts.length?<EmptyState title="Aucun compte financier" description="Crée ton premier compte bancaire, de microfinance, de caisse, Mobile Money, de chèques ou autre compte pour commencer."/>:
          <div className="grid2">{accounts.map((a:any)=><div className="card" key={a.id}>
            <div className="muted">{a.type==="bank"?(a.details?.institution_category==="microfinance"?"Microfinance":"Banque"):a.type==="cash"?"Caisse":a.type==="mobile_money"?"Mobile Money":a.type==="cheque_clearing"?"Chèques à encaisser":a.type==="other"?"Autre compte":a.details?.institution_category==="microfinance"?"Microfinance":"Banque"}</div>
            <h3>{a.name}</h3><p className="muted"><code>{a.magnisa_reference || "-"}</code></p><div className="metric">{money(a.balance,accountCurrency(a))}</div>
            {!a.is_active&&<p className="muted">Compte inactif</p>}
            <Link className="button" href={`/tresorerie/comptes/${a.id}`}>Voir les mouvements</Link>
          </div>)}</div>}
        </section>}
        receipts={<section className="section">
          
          <p className="muted">Entrées enregistrées dans les comptes de trésorerie, hors transferts entre comptes. Vue limitée aux 100 derniers mouvements chargés.</p>
          <div className="grid2">{totalsByCurrency(receiptTransactions).map(([currency,total])=><div className="card" key={currency}><div className="muted">Total {currency}</div><div className="metric">{money(total,currency)}</div></div>)}</div>
          {renderTransactionTable(receiptTransactions,"Aucun encaissement","Les paiements clients et autres entrées validées apparaîtront ici.")}
        </section>}
        disbursements={<section className="section">
          
          <p className="muted">Sorties enregistrées, frais et règlements, hors transferts entre comptes. Vue limitée aux 100 derniers mouvements chargés.</p>
          <div className="grid2">{totalsByCurrency(disbursementTransactions).map(([currency,total])=><div className="card" key={currency}><div className="muted">Total {currency}</div><div className="metric">{money(Math.abs(total),currency)}</div></div>)}</div>
          {renderTransactionTable(disbursementTransactions,"Aucun décaissement","Les dépenses, règlements fournisseurs, salaires et remboursements apparaîtront ici.")}
        </section>}
        cashJournal={<section className="section">
          
          <p className="muted">Journal chronologique de tous les mouvements des comptes, transferts compris. Affichage des 100 dernières opérations.</p>
          {renderTransactionTable(transactions,"Aucun mouvement","Les opérations réelles enregistrées apparaîtront ici.")}
        </section>}
        transfers={<section className="section">
          
          <p className="muted">Enregistre uniquement un débit déjà constaté sur le compte source. Le destinataire n'est crédité dans MAGNISA qu'après confirmation de son crédit réel.</p>
          <div>
            {internalTransfersError
              ? <p role="alert" className="error">Le suivi des transferts internes est temporairement indisponible. Aucun nouveau virement ne peut être confirmé depuis cet écran tant que les données ne sont pas accessibles.</p>
              : <FormDialog title="Enregistrer un virement interne" buttonLabel="+ Enregistrer un virement"><InternalTransferForm action={recordInternalTransferDebit} accounts={accounts.filter((a:any)=>a.is_active)} requestKey={randomUUID()}/></FormDialog>}

          </div>
          <h3>Suivi et confirmation des crédits</h3>
          {internalTransfersError
            ? <p className="muted" role="status">Le registre des transferts ne peut pas être consulté pour le moment.</p>
            : !internalTransfers.length?<EmptyState title="Aucun transfert suivi" description="Le premier transfert réel enregistré apparaîtra ici."/>:
          <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Date / référence</th><th>Trajet</th><th>Débit source</th><th>Frais</th><th>Crédit attendu</th><th>État / confirmation</th></tr></thead><tbody>
          {internalTransfers.map((t:any)=><tr key={t.id}>
            <td data-label="Date / référence">{t.transfer_date}<div><code>{t.magnisa_reference||"-"}</code></div><div className="muted">Source : {t.source_reference}</div></td>
            <td data-label="Trajet">{accounts.find((a:any)=>a.id===t.source_account_id)?.name||"Source"} → {accounts.find((a:any)=>a.id===t.destination_account_id)?.name||"Destination"}</td>
            <td data-label="Débit source">{money(t.source_debit,accountCurrency(accounts.find((a:any)=>a.id===t.source_account_id)))}</td><td data-label="Frais">{money(t.operator_fee,accountCurrency(accounts.find((a:any)=>a.id===t.source_account_id)))}</td><td data-label="Crédit attendu">{money(t.destination_credit,accountCurrency(accounts.find((a:any)=>a.id===t.destination_account_id)))}</td>
            <td data-label="État / confirmation">{t.status==="completed"?<><strong>Crédit confirmé</strong><div className="muted">{t.received_date} · {t.destination_reference}</div></>:
              <FormDialog title="Confirmer la réception du virement interne" buttonLabel="Confirmer le crédit reçu"><form action={confirmInternalTransferCredit} className="form">
                <strong>En transit</strong><input type="hidden" name="transfer_id" value={t.id}/>
                <label>Date de réception<input type="date" name="date" min={t.transfer_date} required/></label>
                <label>Référence du crédit<input name="reference" required minLength={2} placeholder="Relevé destinataire"/></label>
                <button className="button" type="submit">Confirmer le crédit reçu</button>
              </form></FormDialog>}
            </td></tr>)}
          </tbody></table></div>}
          <h3>Historique des transferts antérieurs</h3>
          <p className="muted">Les anciens transferts déjà comptabilisés restent visibles dans Mouvements. Ils ne sont pas recréés dans le nouveau suivi.</p>
        </section>}
        reconciliation={<section className="section">
          <p className="muted">Importe les relevés externes puis rapproche chaque ligne avec un mouvement déjà enregistré dans MAGNISA. L'import ne crée jamais de mouvement financier.</p>
          <TreasuryBankStatementImport accounts={accounts.filter((account:any)=>account.is_active&&["bank","mobile_money"].includes(account.type))} statements={bankStatementsData??[]} canImport={canReconcile} importStatement={importBankStatement} loadStatementDetails={loadBankStatementDetails} matchLine={matchBankStatementLine} ignoreLine={ignoreBankStatementLine} finalizeStatement={finalizeBankStatement}/>
          <h3>Contrôle des soldes internes</h3>
          {reconciliationsError
            ? <p className="error" role="alert">Les données de contrôle interne sont actuellement indisponibles.</p>
            : !reconciliations.length?<EmptyState title="Aucun rapprochement disponible" description="Aucune donnée de contrôle à afficher."/>:
          <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Compte</th><th>Solde</th><th>Somme des mouvements</th><th>Écart</th><th>État</th></tr></thead><tbody>
          {reconciliations.map((a:any)=><tr key={a.financial_account_id}><td data-label="Compte">{a.name}</td><td data-label="Solde">{money(a.balance,accountCurrency(accounts.find((account:any)=>account.id===a.financial_account_id)))}</td><td data-label="Somme des mouvements">{money(a.movements_sum,accountCurrency(accounts.find((account:any)=>account.id===a.financial_account_id)))}</td><td data-label="Écart">{money(a.balance_difference,accountCurrency(accounts.find((account:any)=>account.id===a.financial_account_id)))}</td><td data-label="État">{a.reconciliation_status||"À contrôler"}</td></tr>)}
          </tbody></table></div>}
        </section>}
        forecasts={<section className="section">
          
          <p className="muted">Échéances des 90 prochains jours et retards connus, calculés à partir des factures et échéanciers enregistrés. Montants dans la devise de référence de l'organisation, sans conversion de devises.</p>
          {forecastError
            ? <p className="error" role="alert">Les prévisions ne sont pas disponibles pour le moment. Les autres espaces de trésorerie restent consultables.</p>
            : <>
              <div className="grid2">
                <div className="card"><div className="muted">Créances clients ouvertes</div><div className="metric">{money(forecastInflows,forecastCurrency)}</div></div>
                <div className="card"><div className="muted">Sorties fournisseurs et emprunts</div><div className="metric">{money(forecastOutflows,forecastCurrency)}</div></div>
              </div>
              {Object.values(forecastSources).some((allowed:any)=>allowed===false)&&<p className="muted">Certaines sources sont masquées selon les autorisations de votre rôle dans l'organisation.</p>}
              {forecastProjection && <section className="section" aria-label="Projection indicative du solde de trésorerie">
                <h3>Projection indicative du solde — {forecastProjection.currency}</h3>
                <p className="muted">Solde initial : {money(forecastProjection.openingBalance,forecastProjection.currency)} · Solde projeté à la dernière échéance datée : {money(forecastProjection.closingBalance,forecastProjection.currency)}. Cette projection additionne les soldes des comptes actifs dans la devise de référence et les échéances autorisées ; elle n'est ni une garantie de paiement ni une conversion de devises.</p>
                {forecastProjection.overdueCount>0&&<p className="muted" role="status">{forecastProjection.overdueCount} échéance(s) en retard sont reportées à la date de référence pour rendre le risque visible.</p>}
                {forecastProjection.days.length>0?<div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Date projetée</th><th>Entrées</th><th>Sorties</th><th>Solde prévisionnel</th><th>Échéances en retard</th></tr></thead><tbody>
                  {forecastProjection.days.map((day:any)=><tr key={day.date}><td data-label="Date projetée">{day.date}</td><td data-label="Entrées">{money(day.inflows,forecastCurrency)}</td><td data-label="Sorties">{money(day.outflows,forecastCurrency)}</td><td data-label="Solde prévisionnel"><strong>{money(day.closingBalance,forecastCurrency)}</strong></td><td data-label="Échéances en retard">{day.overdueItems||"—"}</td></tr>)}
                </tbody></table></div>:<EmptyState title="Aucune échéance datée" description="Les soldes actuels restent visibles ; les montants sans date ne sont pas projetés arbitrairement."/>}
                {forecastProjection.unscheduledCount>0&&<p className="muted">{forecastProjection.unscheduledCount} montant(s), soit {money(forecastProjection.unscheduledAmount,forecastCurrency)}, restent hors de la courbe faute de date fiable. Les paies non planifiées sont notamment conservées séparément.</p>}
              </section>}
              <h3>Factures clients ouvertes</h3>
              {forecastSources.customer_invoices
                ? renderForecastTable(forecastReceivables,"Aucune facture client ouverte dans l'horizon sélectionné.")
                : <p className="muted">Source non accessible : permission de consultation des factures requise.</p>}
              <h3>Factures fournisseurs ouvertes</h3>
              {forecastSources.supplier_invoices
                ? renderForecastTable(forecastSupplierPayables,"Aucune facture fournisseur ouverte dans l'horizon sélectionné.")
                : <p className="muted">Source non accessible : permission de consultation des fournisseurs requise.</p>}
              <h3>Échéances d'emprunts</h3>
              {forecastSources.loans
                ? renderForecastTable(forecastLoanInstallments,"Aucune échéance d'emprunt ouverte dans l'horizon sélectionné.")
                : <p className="muted">Source non accessible : permission de consultation financière requise.</p>}
              <h3>Paie validée à planifier</h3>
              {forecastSources.payroll
                ? <><p className="muted">Montants nets restant à régler, présentés séparément car le module paie ne fournit pas de date de décaissement prévisionnelle.</p><div className="metric">{money(forecastPayrollTotal,forecastCurrency)}</div>{renderForecastTable(forecastPayroll,"Aucun bulletin validé restant à payer.")}</>
                : <p className="muted">Source non accessible : permission de consultation de la paie requise.</p>}
            </>}
        </section>}
        reports={<section className="section">
          
          <p className="muted">Situation des soldes par devise et contrôle des rapprochements disponibles. Les flux ci-dessous restent limités aux 100 derniers mouvements chargés ; les états réglementaires complets sont accessibles dans les rapports et états financiers généraux.</p>
          <h3>Soldes des comptes actifs par devise</h3>
          <div className="grid2">{accountBalancesByCurrency.map(([currency,balance])=><div className="card" key={currency}><div className="muted">Solde total {currency}</div><div className="metric">{money(balance,currency)}</div></div>)}</div>
          <h3>Contrôle des rapprochements de comptes</h3>
          {reconciliationsError?<p className="error" role="alert">Les données de rapprochement sont indisponibles ; aucun rapport de contrôle ne peut être certifié.</p>:!reconciliations.length?<EmptyState title="Aucun contrôle disponible" description="Aucune donnée de rapprochement de compte n'est retournée."/>:
            <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Compte</th><th>Solde</th><th>Mouvements</th><th>Écart</th><th>État</th></tr></thead><tbody>{reconciliations.map((item:any)=><tr key={item.financial_account_id}><td data-label="Compte">{item.name}</td><td data-label="Solde">{money(item.balance,accountCurrency(accounts.find((account:any)=>account.id===item.financial_account_id)))}</td><td data-label="Mouvements">{money(item.movements_sum,accountCurrency(accounts.find((account:any)=>account.id===item.financial_account_id)))}</td><td data-label="Écart">{money(item.balance_difference,accountCurrency(accounts.find((account:any)=>account.id===item.financial_account_id)))}</td><td>{item.reconciliation_status||"À contrôler"}</td></tr>)}</tbody></table></div>}
          <h3>Activité récente</h3>
          {renderTransactionTable(transactions.slice(0,100),"Aucun mouvement récent","Les mouvements validés apparaîtront ici.")}
          <div className="grid2">
            <div className="card"><h3>Rapports de gestion</h3><p className="muted">Synthèses et analyses générales de l'entreprise.</p><Link className="button" href="/rapports">Ouvrir les rapports</Link></div>
            <div className="card"><h3>États financiers</h3><p className="muted">Bilan, compte de résultat et états comptables.</p><Link className="button" href="/etats-financiers">Ouvrir les états financiers</Link></div>
          </div>
        </section>}
      />
    </>
  );
}
