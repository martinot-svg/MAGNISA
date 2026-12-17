import { randomUUID } from "node:crypto";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { PaymentEntryForm } from "@/components/payment-entry-form";
import { money } from "@/lib/money";
import { operatorLabel, normalizeMobileMoneyOperator } from "@/lib/mobile-money-tariffs";
import { recordCustomerPaymentV2 } from "@/server/actions/accounting";
import type { requireOrganization } from "@/lib/current-org";

type OrganizationContext = Awaited<ReturnType<typeof requireOrganization>>;

export function CriticalPanelSkeleton({ title }: { title: string }) {
  return (
    <section className="section card" aria-busy="true" aria-label={title}>
      <p role="status" className="muted">Chargement de {title.toLocaleLowerCase("fr")}…</p>
      <div className="module-loading-table" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="module-loading-table-row" key={index}>
            <span className="mg-skeleton" style={{ width: "22%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "34%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "16%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "12%", height: 12 }} />
          </div>
        ))}
      </div>
    </section>
  );
}

export async function ReportMetricsPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data }, { data: org }] = await Promise.all([
    supabase.rpc("dashboard_metrics", { p_org: organizationId }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
  ]);
  const metrics = (data ?? {}) as any;
  if (!(metrics.invoice_count || metrics.payment_count || metrics.expense_count)) {
    return <EmptyState title="Aucune donnée à rapporter" description="Les indicateurs apparaîtront après les premières opérations réelles." />;
  }
  const currency = org?.currency || "MGA";
  return (
    <div className="grid4 section">
      <div className="card"><div className="muted">CA facturé</div><div className="metric">{money(metrics.revenue, currency)}</div></div>
      <div className="card"><div className="muted">Encaissements</div><div className="metric">{money(metrics.receipts, currency)}</div></div>
      <div className="card"><div className="muted">Charges</div><div className="metric">{money(metrics.expenses, currency)}</div></div>
      <div className="card"><div className="muted">Créances</div><div className="metric">{money(metrics.receivables, currency)}</div></div>
    </div>
  );
}

export async function ReportTopCustomersPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: top }, { data: org }] = await Promise.all([
    supabase.from("invoices").select("customer_id,subtotal,customers(name)")
      .eq("organization_id", organizationId).not("status", "in", "(draft,cancelled)"),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
  ]);
  const by = new Map<string, { name: string; amount: number }>();
  for (const invoice of (top ?? []) as any[]) {
    const key = invoice.customer_id;
    const current = by.get(key) || { name: invoice.customers?.name || "Client", amount: 0 };
    current.amount += Number(invoice.subtotal || 0);
    by.set(key, current);
  }
  const rows = [...by.values()].sort((a, b) => b.amount - a.amount).slice(0, 10);
  return (
    <section className="section">
      <h2>Chiffre d'affaires par client</h2>
      {!rows.length ? <EmptyState title="Aucun chiffre d'affaires client" description="Les données seront affichées après l'émission de factures." /> : (
        <div className="tableWrap"><table>
          <thead><tr><th>Client</th><th className="right">CA</th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={index}><td>{row.name}</td><td className="right">{money(row.amount, org?.currency || "MGA")}</td></tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}

export async function PaymentHistoryPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: paymentsData }, { data: org }] = await Promise.all([
    supabase.from("payments").select("id,magnisa_reference,reference,amount,method,paid_at,status,invoice_id,customer_id,mobile_operator,mobile_money_fee_amount,mobile_money_fee_reimbursement,mobile_money_fee_bearer,invoices(number),customers(name,email)")
      .eq("organization_id", organizationId).order("paid_at", { ascending: false }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
  ]);
  const payments = paymentsData ?? [];
  const currency = org?.currency || "MGA";
  if (!payments.length) {
    return <EmptyState title="Aucun paiement" description="Les paiements apparaîtront ici lorsqu'ils seront réellement enregistrés." />;
  }
  return (
    <div className="tableWrap"><table>
      <thead><tr><th>Date</th><th>Facture</th><th>Client</th><th>Mode</th><th>Opérateur</th><th>Référence MAGNISA</th><th>Référence externe / reçu</th><th className="right">Facture réglée</th><th className="right">Frais Mobile Money</th><th className="right">Total reçu</th><th>Action</th></tr></thead>
      <tbody>{payments.map((payment: any) => {
        const operator = normalizeMobileMoneyOperator(payment.mobile_operator);
        const reimbursement = Number(payment.mobile_money_fee_reimbursement || 0);
        const fee = Number(payment.mobile_money_fee_amount || 0);
        return <tr key={payment.id}>
          <td>{payment.paid_at}</td><td>{payment.invoices?.number}</td><td>{payment.customers?.name}</td>
          <td>{payment.method}</td><td>{operator ? operatorLabel(operator) : "-"}</td>
          <td><code>{payment.magnisa_reference || "-"}</code></td><td>{payment.reference || "-"}</td>
          <td className="right">{money(payment.amount, currency)}</td>
          <td className="right">{reimbursement ? money(reimbursement, currency) : fee ? money(fee, currency) : "-"}</td>
          <td className="right">{money(Number(payment.amount) + reimbursement, currency)}</td>
          <td>{payment.customers?.email && <Link className="button" href={`/orbit/magnibox?composeTo=${encodeURIComponent(payment.customers.email)}&customerId=${payment.customer_id}&templateKey=payment_confirmation&numero=${encodeURIComponent(payment.invoices?.number || payment.reference || "paiement")}&paymentId=${payment.id}&invoiceId=${payment.invoice_id || ""}`}>Confirmer par e-mail</Link>}</td>
        </tr>;
      })}</tbody>
    </table></div>
  );
}

export async function PaymentComposerPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: invoicesData }, { data: accountsData }, { data: org }] = await Promise.all([
    supabase.from("invoices").select("id,number,balance_due,customers(name)")
      .eq("organization_id", organizationId).in("status", ["issued", "partially_paid", "overdue"]).gt("balance_due", 0),
    supabase.from("financial_accounts").select("id,name,type,details,mvola_account_category")
      .eq("organization_id", organizationId).eq("is_active", true),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
  ]);
  const invoices = invoicesData ?? [];
  const accounts = accountsData ?? [];
  const currency = org?.currency || "MGA";
  return (
    <FormDialog title="Enregistrer un paiement" buttonLabel="+ Enregistrer un paiement">
      <PaymentEntryForm
        key={randomUUID()}
        action={recordCustomerPaymentV2}
        requestKey={randomUUID()}
        currency={currency}
        invoices={invoices.map((invoice: any) => ({ id: invoice.id, number: invoice.number, balance_due: Number(invoice.balance_due), customerName: invoice.customers?.name || "Client" }))}
        accounts={accounts.map((account: any) => ({ id: account.id, name: account.name, type: account.type, category: account.mvola_account_category || account.details?.account_type || null }))}
      />
    </FormDialog>
  );
}
