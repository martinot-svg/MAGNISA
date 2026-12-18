import { Suspense } from "react";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton } from "@/components/critical-progressive-panels";
import { EmptyState } from "@/components/empty-state";
import { DashboardView } from "@/components/dashboard-view";
import { money } from "@/lib/money";
import { sumOverdueBalance } from "@/lib/magnisa-next/analytics";

type DashboardSupabase = any;
function labelMonth(d: Date) {
  return new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(d).replace(".", "");
}
function todayInBusinessTimezone() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Indian/Antananarivo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
function buildAging(invoices: Array<{ due_date: string | null; balance_due: number | string }>) {
  const buckets = [{ label: "Non échues", value: 0 }, { label: "1–30 jours", value: 0 }, { label: "31–60 jours", value: 0 }, { label: "61–90 jours", value: 0 }, { label: "+90 jours", value: 0 }];
  const now = new Date();
  for (const invoice of invoices) {
    const amount = Number(invoice.balance_due || 0);
    if (!invoice.due_date) { buckets[0].value += amount; continue; }
    const days = Math.floor((now.getTime() - new Date(invoice.due_date).getTime()) / 86400000);
    if (days <= 0) buckets[0].value += amount;
    else if (days <= 30) buckets[1].value += amount;
    else if (days <= 60) buckets[2].value += amount;
    else if (days <= 90) buckets[3].value += amount;
    else buckets[4].value += amount;
  }
  return buckets;
}

async function DashboardCommercialPanel() {
  const ctx = await requireOrganization();
  const { supabase, organizationId } = ctx;
  const [canBilling, canSales] = await Promise.all([hasPermission(ctx, "billing.view"), hasPermission(ctx, "sales.view")]);
  if (!canBilling && !canSales) return <EmptyState title="Indicateurs commerciaux restreints" description="Aucune permission de lecture commerciale n'est attribuée à votre rôle." />;
  const [{ data: org }, invoicesResult, quotesResult] = await Promise.all([
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    canBilling ? supabase.from("invoices").select("due_date,balance_due,status").eq("organization_id", organizationId).not("status", "in", '("draft","cancelled","paid")') : Promise.resolve({ data: [], error: null }),
    canSales ? supabase.from("quotes").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).in("status", ["accepted", "converted"]) : Promise.resolve({ count: 0, error: null }),
  ]);
  if (invoicesResult.error || quotesResult.error) throw new Error("Impossible de charger les indicateurs commerciaux.");
  const invoices = invoicesResult.data ?? [];
  const agingInvoices = invoices.filter((invoice: any) => Number(invoice.balance_due || 0) > 0);
  const currency = org?.currency || "MGA";
  const today = todayInBusinessTimezone();
  const receivables = invoices.reduce((sum: number, invoice: any) => sum + Number(invoice.balance_due || 0), 0);
  const overdue = sumOverdueBalance(agingInvoices.map((invoice: any) => ({ status: String(invoice.status), total: invoice.balance_due, balanceDue: invoice.balance_due, dueDate: invoice.due_date })), today);
  const overdueCount = agingInvoices.filter((invoice: any) => invoice.due_date && invoice.due_date < today).length;
  const items = [
    ...(canBilling ? [
      { id: "receivables", label: "Créances clients", value: money(receivables, currency) },
      { id: "overdue", label: "Factures en retard", value: String(overdueCount) },
      { id: "overdue_amount", label: "Montant restant en retard", value: money(overdue, currency) },
    ] : []),
    ...(canSales ? [{ id: "quotes", label: "Devis acceptés", value: String(quotesResult.count ?? 0) }] : []),
  ];
  if (!invoices.length && !(quotesResult.count ?? 0)) return <EmptyState title="Aucune donnée commerciale" description="Les créances et devis acceptés apparaîtront ici après les premières opérations." />;
  return <DashboardView scope="commercial" organizationId={organizationId} items={items} months={[]} age={buildAging(agingInvoices)} cashByType={[]} debtBreakdown={[]} currency={currency} mixedCurrencyAccounts={false} />;
}

async function DashboardTreasuryPanel() {
  const ctx = await requireOrganization();
  const { supabase, organizationId } = ctx;
  if (!(await hasPermission(ctx, "treasury.view"))) return <EmptyState title="Indicateurs de trésorerie restreints" description="La permission treasury.view est nécessaire pour consulter les soldes et flux." />;
  const canBilling = await hasPermission(ctx, "billing.view");
  const [{ data: org }, { data: metrics, error: metricsError }, { data: accountsData, error: accountsError }] = await Promise.all([
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.rpc("dashboard_metrics", { p_org: organizationId }),
    supabase.from("financial_accounts").select("type,balance,details").eq("organization_id", organizationId),
  ]);
  if (metricsError) throw new Error("Impossible de charger les indicateurs financiers du Dashboard : " + metricsError.message);
  const currency = org?.currency || "MGA";
  const m = (metrics ?? {}) as any;
  const accounts = accountsData ?? [];
  const months = (Array.isArray(m.months) ? m.months : []).map((entry: any) => {
    const [year, month] = String(entry.key).split("-").map(Number);
    return { key: String(entry.key), label: labelMonth(new Date(year, month - 1, 1)), revenue: Number(entry.revenue || 0), receipts: Number(entry.receipts || 0), expenses: Number(entry.expenses || 0) };
  });
  const cashByType = ["bank", "cash", "mobile_money", "cheque_clearing", "other"].map((type) => ({
    label: type === "bank" ? "Banque" : type === "cash" ? "Caisse" : type === "mobile_money" ? "Mobile Money" : type === "cheque_clearing" ? "Chèques" : "Autre compte",
    value: accounts.filter((account: any) => account.type === type && (account.details?.currency || currency) === currency).reduce((sum: number, account: any) => sum + Number(account.balance || 0), 0),
  }));
  const mixedCurrencyAccounts = accounts.some((account: any) => (account.details?.currency || currency) !== currency);
  const items = [
    ...(canBilling ? [{ id: "revenue", label: "Chiffre d'affaires facturé", value: money(Number(m.revenue || 0), currency) }] : []),
    { id: "receipts", label: "Encaissements confirmés", value: money(Number(m.receipts || 0), currency) },
    { id: "expenses", label: "Charges payées", value: money(Number(m.expenses || 0), currency) },
    { id: "cash", label: "Trésorerie disponible", value: money(Number(m.cash_available || 0), currency) },
  ];
  if (!Number(m.invoice_count || 0) && !Number(m.payment_count || 0) && !Number(m.expense_count || 0) && !accounts.length) return <EmptyState title="Aucune donnée financière" description="Les flux et soldes apparaîtront après les premières opérations." />;
  return <>{accountsError && <p role="status" className="notice">Les soldes des comptes financiers ne sont pas disponibles actuellement ; les autres indicateurs restent affichés.</p>}<DashboardView scope="treasury" organizationId={organizationId} items={items} months={months} age={[]} cashByType={cashByType} debtBreakdown={[]} currency={currency} mixedCurrencyAccounts={mixedCurrencyAccounts} /></>;
}

async function DashboardCommitmentsPanel() {
  const ctx = await requireOrganization();
  const { supabase, organizationId } = ctx;
  const [canSuppliers, canFinance] = await Promise.all([hasPermission(ctx, "suppliers.view"), hasPermission(ctx, "finance.view")]);
  if (!canSuppliers && !canFinance) return <EmptyState title="Engagements financiers restreints" description="Les permissions suppliers.view ou finance.view sont nécessaires pour consulter ces données." />;
  const [{ data: org }, suppliersResult, taxResult, socialResult, loansResult, partnersResult] = await Promise.all([
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    canSuppliers ? supabase.from("supplier_invoices").select("balance_due").eq("organization_id", organizationId).gt("balance_due", 0).neq("status", "cancelled") : Promise.resolve({ data: [], error: null }),
    canFinance ? supabase.from("tax_obligations").select("amount,paid_amount").eq("organization_id", organizationId).neq("status", "cancelled") : Promise.resolve({ data: [], error: null }),
    canFinance ? supabase.from("social_obligations").select("amount,paid_amount").eq("organization_id", organizationId).neq("status", "cancelled") : Promise.resolve({ data: [], error: null }),
    canFinance ? supabase.from("loans").select("outstanding_principal").eq("organization_id", organizationId).eq("status", "active") : Promise.resolve({ data: [], error: null }),
    canFinance ? supabase.from("partner_account_movements").select("partner_account_id,direction,amount").eq("organization_id", organizationId) : Promise.resolve({ data: [], error: null }),
  ]);
  if ([suppliersResult, taxResult, socialResult, loansResult, partnersResult].some((result) => result.error)) {
    throw new Error("Impossible de charger les dettes et engagements du Dashboard.");
  }
  const currency = org?.currency || "MGA";
  const suppliers = suppliersResult.data ?? [], tax = taxResult.data ?? [], social = socialResult.data ?? [], loans = loansResult.data ?? [], partners = partnersResult.data ?? [];
  const balances = new Map<string, number>();
  for (const movement of partners as any[]) {
    const key = String(movement.partner_account_id);
    balances.set(key, (balances.get(key) || 0) + (movement.direction === "company_owes_partner" ? Number(movement.amount || 0) : -Number(movement.amount || 0)));
  }
  const debtBreakdown = [
    { label: "Fournisseurs", value: suppliers.reduce((sum: number, row: any) => sum + Number(row.balance_due || 0), 0) },
    { label: "Fiscalité", value: tax.reduce((sum: number, row: any) => sum + Math.max(0, Number(row.amount || 0) - Number(row.paid_amount || 0)), 0) },
    { label: "Social", value: social.reduce((sum: number, row: any) => sum + Math.max(0, Number(row.amount || 0) - Number(row.paid_amount || 0)), 0) },
    { label: "Emprunts", value: loans.reduce((sum: number, row: any) => sum + Number(row.outstanding_principal || 0), 0) },
    { label: "Dû aux associés", value: [...balances.values()].reduce((sum, amount) => sum + Math.max(0, amount), 0) },
  ];
  const total = debtBreakdown.reduce((sum, row) => sum + row.value, 0);
  if (!total) return <EmptyState title="Aucun engagement enregistré" description="Les dettes fournisseurs, fiscales, sociales et financières apparaîtront ici." />;
  return <DashboardView scope="commitments" organizationId={organizationId} items={[{ id: "debts", label: "Dettes et engagements", value: money(total, currency) }]} months={[]} age={[]} cashByType={[]} debtBreakdown={debtBreakdown} currency={currency} mixedCurrencyAccounts={false} />;
}

async function DashboardWorkspace() {
  const { supabase, organizationId } = await requireOrganization();
  const { data: org } = await supabase.from("organizations").select("currency").eq("id", organizationId).single();
  const currency = org?.currency || "MGA";
  return <>
    <div className="pageHead magnisa-dashboard-header"><div><p className="eyebrow">MAGNISA / PILOTAGE FINANCIER</p><h1>Vue d'ensemble</h1><p>Votre activité, vos flux et vos engagements en un seul regard.</p></div><div className="magnisa-dashboard-meta"><span>DONNÉES RÉELLES</span><strong>{currency}</strong></div></div>
    <section className="section"><h2>Indicateurs commerciaux</h2><Suspense fallback={<CriticalPanelSkeleton title="Indicateurs commerciaux" />}><DashboardCommercialPanel /></Suspense></section>
    <section className="section"><h2>Indicateurs de trésorerie et financiers</h2><Suspense fallback={<CriticalPanelSkeleton title="Indicateurs financiers et de trésorerie" />}><DashboardTreasuryPanel /></Suspense></section>
    <section className="section"><h2>Dettes et engagements</h2><Suspense fallback={<CriticalPanelSkeleton title="Dettes et engagements" />}><DashboardCommitmentsPanel /></Suspense></section>
  </>;
}

export default function DashboardPage(props: any) {
  return <ProgressiveModuleBoundary title="Dashboard" description="Les indicateurs commerciaux, financiers et de trésorerie se chargent indépendamment."><DashboardWorkspace {...props} /></ProgressiveModuleBoundary>;
}
