import {requireOrganization} from "@/lib/current-org";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import {money} from "@/lib/money";
import {EmptyState} from "@/components/empty-state";
import {DashboardView} from "@/components/dashboard-view";
import {sumOverdueBalance} from "@/lib/magnisa-next/analytics";

type DashboardSupabase = any;

async function loadDashboardCommercialData(supabase: DashboardSupabase, organizationId: string) {
  return supabase.from("invoices").select("due_date,balance_due,status")
    .eq("organization_id", organizationId).gt("balance_due", 0)
    .not("status", "in", '("draft","cancelled","paid")');
}

async function loadDashboardTreasuryData(supabase: DashboardSupabase, organizationId: string) {
  return supabase.from("financial_accounts").select("type,balance,details")
    .eq("organization_id", organizationId);
}

async function loadDashboardCommitmentData(supabase: DashboardSupabase, organizationId: string) {
  return Promise.all([
    supabase.from("supplier_invoices").select("balance_due").eq("organization_id", organizationId).gt("balance_due", 0).neq("status", "cancelled"),
    supabase.from("tax_obligations").select("amount,paid_amount").eq("organization_id", organizationId).neq("status", "cancelled"),
    supabase.from("social_obligations").select("amount,paid_amount").eq("organization_id", organizationId).neq("status", "cancelled"),
    supabase.from("loans").select("outstanding_principal").eq("organization_id", organizationId).eq("status", "active"),
    supabase.from("partner_account_movements").select("partner_account_id,direction,amount").eq("organization_id", organizationId),
  ]);
}

function labelMonth(d:Date){return new Intl.DateTimeFormat("fr-FR",{month:"short"}).format(d).replace(".","")}
async function DashboardWorkspace() {
  const {supabase,organizationId}=await requireOrganization();const [{data:org},{data:metrics}]=await Promise.all([supabase.from("organizations").select("currency").eq("id",organizationId).single(),supabase.rpc("dashboard_metrics",{p_org:organizationId})]);const currency=org?.currency||"MGA";const m=(metrics??{}) as any;
  const [commercialResult, treasuryResult, commitmentResults] = await Promise.all([
    loadDashboardCommercialData(supabase, organizationId),
    loadDashboardTreasuryData(supabase, organizationId),
    loadDashboardCommitmentData(supabase, organizationId),
  ]);
  const { data: openInvoicesData } = commercialResult;
  const { data: accountsData, error: accountsError } = treasuryResult;
  const [
    { data: suppliersData },
    { data: taxData },
    { data: socialData },
    { data: loansData },
    { data: partnersData },
  ] = commitmentResults;
  const openInvoices=openInvoicesData??[];const accounts=accountsData??[];const suppliers=suppliersData??[];const tax=taxData??[];const social=socialData??[];const loans=loansData??[];const partners=partnersData??[];
  if(accountsError)console.error("[dashboard] financial_accounts query failed:",accountsError.code,accountsError.message);
  const months=(Array.isArray(m.months)?m.months:[]).map((x:any)=>{const [year,month]=String(x.key).split("-").map(Number);const d=new Date(year,month-1,1);return{key:String(x.key),label:labelMonth(d),revenue:Number(x.revenue||0),receipts:Number(x.receipts||0),expenses:Number(x.expenses||0)}});
  const now=new Date();const age=[{label:"Non échues",value:0},{label:"1–30 jours",value:0},{label:"31–60 jours",value:0},{label:"61–90 jours",value:0},{label:"+90 jours",value:0}];for(const x of openInvoices as any[]){const v=Number(x.balance_due||0);if(!x.due_date){age[0].value+=v;continue}const diff=Math.floor((now.getTime()-new Date(x.due_date).getTime())/86400000);if(diff<=0)age[0].value+=v;else if(diff<=30)age[1].value+=v;else if(diff<=60)age[2].value+=v;else if(diff<=90)age[3].value+=v;else age[4].value+=v}
  const cashByType=["bank","cash","mobile_money","cheque_clearing","other"].map(type=>({label:type==="bank"?"Banque":type==="cash"?"Caisse":type==="mobile_money"?"Mobile Money":type==="cheque_clearing"?"Chèques":"Autre compte",value:(accounts as any[]).filter(a=>a.type===type&&(a.details?.currency||currency)===currency).reduce((sum,a)=>sum+Number(a.balance||0),0)}));
  const mixedCurrencyAccounts=(accounts as any[]).some(a=>(a.details?.currency||currency)!==currency);
  const balances=new Map<string,number>();for(const p of partners as any[]){const k=String(p.partner_account_id);balances.set(k,(balances.get(k)||0)+(p.direction==="company_owes_partner"?Number(p.amount||0):-Number(p.amount||0)))}
  const debtBreakdown=[
    {label:"Fournisseurs",value:(suppliers as any[]).reduce((s,x)=>s+Number(x.balance_due||0),0)},
    {label:"Fiscalité",value:(tax as any[]).reduce((s,x)=>s+Math.max(0,Number(x.amount||0)-Number(x.paid_amount||0)),0)},
    {label:"Social",value:(social as any[]).reduce((s,x)=>s+Math.max(0,Number(x.amount||0)-Number(x.paid_amount||0)),0)},
    {label:"Emprunts",value:(loans as any[]).reduce((s,x)=>s+Number(x.outstanding_principal||0),0)},
    {label:"Dû aux associés",value:[...balances.values()].reduce((s,x)=>s+Math.max(0,x),0)}
  ];
  const hasData=(m.invoice_count??0)+(m.payment_count??0)+(m.expense_count??0)>0;
  const dateParts = new Intl.DateTimeFormat("en", { timeZone: "Indian/Antananarivo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const datePart = (type: string) => dateParts.find(part => part.type === type)?.value ?? "";
  const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
  const overdueAmount = sumOverdueBalance(openInvoices.map((invoice: any) => ({
    status: String(invoice.status),
    total: invoice.balance_due,
    balanceDue: invoice.balance_due,
    dueDate: invoice.due_date,
  })), today);
  const items=[
    {id:"revenue",label:"Chiffre d'affaires facturé",value:money(Number(m.revenue||0),currency)},
    {id:"receipts",label:"Encaissements confirmés",value:money(Number(m.receipts||0),currency)},
    {id:"expenses",label:"Charges payées",value:money(Number(m.expenses||0),currency)},
    {id:"receivables",label:"Créances clients",value:money(Number(m.receivables||0),currency)},
    {id:"cash",label:"Trésorerie disponible",value:money(Number(m.cash_available||0),currency)},
    {id:"overdue",label:"Factures en retard",value:String(m.overdue_invoice_count??0)},
    {id:"overdue_amount",label:"Montant restant en retard",value:money(overdueAmount,currency)},
    {id:"quotes",label:"Devis acceptés",value:String(m.accepted_quote_count??0)},
    {id:"debts",label:"Dettes et engagements",value:money(debtBreakdown.reduce((s,x)=>s+x.value,0),currency)}
  ];
  return <>{accountsError&&<p role="status" className="notice">Les soldes des comptes financiers ne sont pas disponibles actuellement. Les autres indicateurs restent affichés lorsque leurs données sont accessibles.</p>}<div className="pageHead magnisa-dashboard-header"><div><p className="eyebrow">MAGNISA / PILOTAGE FINANCIER</p><h1>Vue d'ensemble</h1><p>Votre activité, vos flux et vos engagements en un seul regard.</p></div><div className="magnisa-dashboard-meta"><span>DONNÉES RÉELLES</span><strong>{currency}</strong></div></div>{!hasData?<EmptyState title="Aucune donnée financière" description="Crée d'abord un client, une prestation puis un devis ou une facture. MAGNISA n'affiche aucune statistique fictive."/>:<DashboardView organizationId={organizationId} items={items} months={months} age={age} cashByType={cashByType} debtBreakdown={debtBreakdown} currency={currency} mixedCurrencyAccounts={mixedCurrencyAccounts}/>}</>;
}


export default function DashboardPage(props: any) { return <ProgressiveModuleBoundary title="Dashboard" description="Chargement progressif de l’espace Dashboard."><DashboardWorkspace {...props} /></ProgressiveModuleBoundary>; }
