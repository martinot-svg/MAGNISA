import { DisplayAmount } from "@/components/currency-display-context";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { PaymentEntryForm } from "@/components/payment-entry-form";
import { PurchaseOrderForm } from "@/components/purchase-order-form";
import { createExpenseV2 as createExpense } from "@/server/actions/accounting";
import { postPurchaseReceipt } from "@/server/actions/procurement";
import { operatorLabel, normalizeMobileMoneyOperator } from "@/lib/mobile-money-tariffs";
import { recordCustomerPaymentV2, updateCustomerPaymentRemitterFromPayments, registerCustomerPaymentRefund, executeCustomerPaymentRefund, cancelCustomerPaymentRefund, failCustomerPaymentRefund } from "@/server/actions/accounting";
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
      <div className="card"><div className="muted">CA facturé</div><div className="metric">{<DisplayAmount amount={metrics.revenue} sourceCurrency={currency} />}</div></div>
      <div className="card"><div className="muted">Encaissements</div><div className="metric">{<DisplayAmount amount={metrics.receipts} sourceCurrency={currency} />}</div></div>
      <div className="card"><div className="muted">Charges</div><div className="metric">{<DisplayAmount amount={metrics.expenses} sourceCurrency={currency} />}</div></div>
      <div className="card"><div className="muted">Créances</div><div className="metric">{<DisplayAmount amount={metrics.receivables} sourceCurrency={currency} />}</div></div>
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
          <tbody>{rows.map((row, index) => <tr key={index}><td>{row.name}</td><td className="right">{<DisplayAmount amount={row.amount} sourceCurrency={org?.currency || "MGA"} />}</td></tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}

export async function PaymentHistoryPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: paymentsData }, { data: org }, { data: accountsData }] = await Promise.all([
    supabase.from("payments").select("id,magnisa_reference,reference,amount,method,paid_at,status,invoice_id,customer_id,mobile_operator,mobile_money_fee_amount,mobile_money_fee_reimbursement,mobile_money_fee_bearer,remitter_name,payment_details,invoices(number),customers(name,email)")
      .eq("organization_id", organizationId).order("paid_at", { ascending: false }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("financial_accounts").select("id,name,type,details").eq("organization_id",organizationId).eq("is_active",true),
  ]);
  const payments = paymentsData ?? [];
  const currency = org?.currency || "MGA";
  const accounts = (accountsData ?? []).filter((account:any)=>
    String(account.details?.currency || "MGA").toUpperCase()===String(currency).toUpperCase()
  );
  const refundResult = payments.length
    ? await supabase.from("customer_payment_refunds" as any)
        .select("id,payment_id,amount,status,execution_status,refund_method,refund_reference,reason,requested_at,execution_date,executed_at,proof_reference,failure_reason,cancellation_reason,cancelled_at")
        .eq("organization_id",organizationId)
        .in("payment_id",payments.map((payment:any)=>payment.id))
        .order("requested_at",{ascending:false})
    : {data:[],error:null};
  if(refundResult.error) throw new Error("Impossible de charger les remboursements : "+refundResult.error.message);
  const refundsByPayment=new Map<string,any[]>();
  for(const refund of (refundResult.data??[]) as any[]) {
    const rows=refundsByPayment.get(refund.payment_id)??[];
    rows.push(refund);refundsByPayment.set(refund.payment_id,rows);
  }
  if (!payments.length) {
    return <EmptyState title="Aucun paiement" description="Les paiements apparaîtront ici lorsqu'ils seront réellement enregistrés." />;
  }
  return (
    <div className="tableWrap"><table>
      <thead><tr><th>Date</th><th>Facture</th><th>Client</th><th>Mode</th><th>Opérateur</th><th>Référence MAGNISA</th><th>Référence de paiement</th><th className="right">Facture réglée</th><th className="right">Frais Mobile Money</th><th className="right">Total reçu</th><th>Remboursements</th><th>Action</th></tr></thead>
      <tbody>{payments.map((payment: any) => {
        const operator = normalizeMobileMoneyOperator(payment.mobile_operator);
        const reimbursement = Number(payment.mobile_money_fee_reimbursement || 0);
        const fee = Number(payment.mobile_money_fee_amount || 0);
        const paymentRefunds=refundsByPayment.get(payment.id)??[];
        const refunded=paymentRefunds.filter(refund=>refund.execution_status==="executed")
          .reduce((sum,refund)=>sum+Number(refund.amount||0),0);
        const pending=paymentRefunds.filter(refund=>refund.execution_status==="pending"&&refund.status==="registered");
        const refundable=Math.max(0,Number(payment.amount)-refunded-pending.reduce((sum,refund)=>sum+Number(refund.amount||0),0));
        const canRequest=["confirmed","reconciled"].includes(payment.status)&&refundable>0;
        return <tr key={payment.id}>
          <td>{payment.paid_at}</td><td>{payment.invoices?.number}</td><td>{payment.customers?.name}</td>
          <td>{payment.method}</td><td>{operator ? operatorLabel(operator) : "-"}</td>
          <td><code>{payment.magnisa_reference || "-"}</code></td><td>{payment.reference || "-"}</td>
          <td className="right"><DisplayAmount amount={payment.amount} sourceCurrency={currency} /></td>
          <td className="right">{reimbursement ? <DisplayAmount amount={reimbursement} sourceCurrency={currency} /> : fee ? <DisplayAmount amount={fee} sourceCurrency={currency} /> : "-"}</td>
          <td className="right"><DisplayAmount amount={Number(payment.amount) + reimbursement} sourceCurrency={currency} /></td>
          <td>
            <div className="stack">
              <strong><DisplayAmount amount={refunded} sourceCurrency={currency} /> remboursé</strong>
              {paymentRefunds.map(refund=><div key={refund.id} className="muted">
                {refund.status==="registered"&&refund.execution_status==="failed"?"Échec d’exécution":refund.status==="registered"?"Demande enregistrée":refund.status==="partially_refunded"?"Partiellement remboursé":refund.status==="refunded"?"Remboursé":"Demande annulée"}
                {" · "}<DisplayAmount amount={refund.amount} sourceCurrency={currency}/>
                {refund.execution_status==="pending"&&<span> · En attente d'exécution</span>}
                <div className="muted">Mode : {refund.refund_method} · Référence : {refund.refund_reference}</div>
                <div className="muted">Motif : {refund.reason}</div>
                {refund.execution_status==="executed"&&<div className="muted">Exécuté le {refund.execution_date} · Justificatif : {refund.proof_reference}</div>}
                {refund.failure_reason&&<div className="muted">Échec : {refund.failure_reason}</div>}
                {refund.cancellation_reason&&<div className="muted">Annulation : {refund.cancellation_reason}</div>}
              </div>)}
              {canRequest&&<FormDialog title="Demander un remboursement de paiement" buttonLabel="Demander un remboursement" buttonClassName="button">
                <form action={registerCustomerPaymentRefund} className="form">
                  <input type="hidden" name="payment_id" value={payment.id}/>
                  <input type="hidden" name="request_key" value={randomUUID()}/>
                  <p className="muted">Montant encore disponible, après demandes en attente : <strong><DisplayAmount amount={refundable} sourceCurrency={currency}/></strong>. Cette demande ne débite pas la trésorerie.</p>
                  <div className="field"><label>Montant à rembourser</label><input name="amount" type="number" min="0.01" max={refundable.toFixed(2)} step="0.01" required/></div>
                  <div className="field"><label>Mode de remboursement</label><select name="refund_method" defaultValue={payment.method} required>
                    <option value="bank_transfer">Virement bancaire</option><option value="cash">Espèces</option><option value="mobile_money">Mobile Money</option><option value="cheque">Chèque</option><option value="card">Carte</option><option value="other">Autre</option>
                  </select></div>
                  <div className="field"><label>Référence du remboursement</label><input name="refund_reference" maxLength={120} required/></div>
                  <div className="field"><label>Motif</label><textarea name="reason" minLength={3} maxLength={500} required/></div>
                  <button className="button primary" type="submit">Enregistrer la demande</button>
                </form>
              </FormDialog>}
            </div>
          </td>
          <td><div className="actions">
            {pending.map(refund=><div key={refund.id} className="actions">
              <FormDialog title="Confirmer l'exécution du remboursement" buttonLabel="Exécuter" buttonClassName="button primary">
                <form action={executeCustomerPaymentRefund} className="form">
                  <input type="hidden" name="refund_id" value={refund.id}/>
                  <p className="muted">L'exécution crée le décaissement et l'écriture comptable. Elle exige une référence de justificatif réelle.</p>
                  <div className="field"><label>Compte de décaissement</label><select name="financial_account_id" required><option value="">Sélectionner</option>{accounts.map((account:any)=><option key={account.id} value={account.id}>{account.name} ({account.type})</option>)}</select></div>
                  <div className="field"><label>Date réelle du remboursement</label><input name="refund_date" type="date" required/></div>
                  <div className="field"><label>Référence du justificatif</label><input name="proof_reference" maxLength={240} required/></div>
                  <button className="button primary" type="submit">Confirmer le décaissement</button>
                </form>
              </FormDialog>
              <FormDialog title="Annuler la demande de remboursement" buttonLabel="Annuler la demande" buttonClassName="button">
                <form action={cancelCustomerPaymentRefund} className="form">
                  <input type="hidden" name="refund_id" value={refund.id}/>
                  <div className="field"><label>Motif d'annulation</label><textarea name="reason" minLength={3} maxLength={500} required/></div>
                  <button className="button" type="submit">Confirmer l'annulation</button>
                </form>
              </FormDialog>
              <FormDialog title="Enregistrer un échec d'exécution" buttonLabel="Signaler un échec" buttonClassName="button">
                <form action={failCustomerPaymentRefund} className="form">
                  <input type="hidden" name="refund_id" value={refund.id}/>
                  <div className="field"><label>Motif de l'échec</label><textarea name="failure_reason" minLength={3} maxLength={500} required/></div>
                  <button className="button" type="submit">Enregistrer l'échec</button>
                </form>
              </FormDialog>
            </div>)}
            <FormDialog title="Corriger le remettant du paiement" buttonLabel="Modifier le remettant" buttonClassName="button">
              <form action={updateCustomerPaymentRemitterFromPayments} className="form">
                <input type="hidden" name="payment_id" value={payment.id} />
                <div className="field"><label htmlFor={`payment-remitter-edit-${payment.id}`}>REMETTANT – Nom et prénoms</label><input id={`payment-remitter-edit-${payment.id}`} name="remitter_name" required maxLength={120} defaultValue={payment.remitter_name || ""} /></div>
                <div className="field"><label htmlFor={`payment-remitter-cin-edit-${payment.id}`}>CIN / N° carte nationale d’identité (facultatif)</label><input id={`payment-remitter-cin-edit-${payment.id}`} name="remitter_cin" maxLength={40} defaultValue={payment.payment_details?.remitter_cin || ""} /></div>
                <p className="muted">La correction est effectuée depuis Paiements client et mise à jour sur le reçu associé. Le montant, le mode de paiement et le numéro du reçu restent inchangés.</p>
                <button className="button primary" type="submit">Enregistrer la correction</button>
              </form>
            </FormDialog>
            {payment.customers?.email && <Link className="button" href={`/orbit/magnibox?composeTo=${encodeURIComponent(payment.customers.email)}&customerId=${payment.customer_id}&templateKey=payment_confirmation&numero=${encodeURIComponent(payment.invoices?.number || payment.reference || "paiement")}&paymentId=${payment.id}&invoiceId=${payment.invoice_id || ""}`}>Confirmer par e-mail</Link>}
          </div></td>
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

export async function AccountingLedgerPanel({ ctx, ledgerPage, ledgerAccount, pageSize, currency }: {
  ctx: OrganizationContext;
  ledgerPage: number;
  ledgerAccount: string;
  pageSize: number;
  currency: string;
}) {
  const { supabase, organizationId } = ctx;
  let query = supabase.from("journal_entry_lines")
    .select("id,account_key,account_label,debit,credit,journal_entry_id,journal_entries!inner(entry_date,reference,description,status)", { count: "exact" })
    .eq("organization_id", organizationId);
  if (ledgerAccount) query = query.eq("account_key", ledgerAccount);
  const { data, error, count } = await query.order("id", { ascending: true }).range((ledgerPage - 1) * pageSize, ledgerPage * pageSize - 1);
  if (error) throw new Error("Impossible de charger le grand livre : " + error.message);
  const rows = data ?? [];
  return (
    <section className="section">
      <h2>Grand livre - écritures détaillées</h2>
      <p className="muted">Lignes réellement enregistrées, paginées par identifiant unique stable. La balance reste calculée séparément sur toutes les écritures.</p>
      {rows.length === pageSize && <p role="alert">Affichage limité à {pageSize} lignes : ce tableau n'est pas un grand livre exhaustif. Prévoir une extraction paginée pour les clôtures.</p>}
      <form method="get" className="form"><div className="field"><label>Compte interne (facultatif)</label><input name="ledger_account" defaultValue={ledgerAccount} placeholder="Tous les comptes" /></div><button className="button">Filtrer le grand livre</button></form>
      <div className="actions">
        {ledgerPage > 1 && <a className="button" href={`/comptabilite?ledger_page=${ledgerPage - 1}&ledger_account=${encodeURIComponent(ledgerAccount)}`}>Page précédente</a>}
        {ledgerPage * pageSize < (count ?? 0) && <a className="button" href={`/comptabilite?ledger_page=${ledgerPage + 1}&ledger_account=${encodeURIComponent(ledgerAccount)}`}>Page suivante</a>}
      </div>
      {!rows.length ? <p>Aucune ligne comptable pour cette page.</p> : (
        <div className="tableWrap"><table>
          <thead><tr><th>Date</th><th>Pièce</th><th>Compte</th><th>Libellé</th><th className="right">Débit</th><th className="right">Crédit</th></tr></thead>
          <tbody>{(rows as any[]).map((line) => { const entry = Array.isArray(line.journal_entries) ? line.journal_entries[0] : line.journal_entries; return <tr key={line.id}>
            <td>{entry?.entry_date || ""}</td><td>{entry?.reference || ""}</td><td>{line.account_key}</td><td>{line.account_label || entry?.description || ""}</td><td className="right">{<DisplayAmount amount={line.debit} sourceCurrency={currency} />}</td><td className="right">{<DisplayAmount amount={line.credit} sourceCurrency={currency} />}</td>
          </tr>; })}</tbody>
        </table></div>
      )}
    </section>
  );
}

export async function HistoricalStockPanel({ ctx, asOf, items, locations }: {
  ctx: OrganizationContext;
  asOf: string | null;
  items: any[];
  locations: any[];
}) {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  const locationMap = new Map(locations.map((location) => [location.id, location]));
  const { supabase, organizationId } = ctx;
  const { data, error } = asOf
    ? await supabase.rpc("stock_balance_as_of", { p_org: organizationId, p_as_of: new Date(asOf + "T23:59:59+03:00").toISOString() })
    : { data: [] as any[], error: null };
  if (error) throw new Error("Impossible de reconstituer le stock historique : " + error.message);
  return (
    <section className="section card"><h2>Reconstitution historique</h2><p className="muted">Recalcule les quantités à partir des mouvements validés jusqu'à la fin de la date choisie.</p>
      <form method="get" className="actions"><input type="date" name="asOf" defaultValue={asOf || ""} required/><button className="button">Afficher le stock à cette date</button></form>
      {asOf && <div className="tableWrap"><table><thead><tr><th>Article</th><th>Destination</th><th>Emplacement</th><th className="right">Quantité au {asOf}</th></tr></thead><tbody>{(data ?? []).map((row: any) => <tr key={row.item_id + ":" + row.stock_location_id + ":" + row.stock_bucket}>
        <td>{itemMap.get(row.item_id)?.name || row.item_id}</td><td>{row.stock_bucket}</td><td>{locationMap.get(row.stock_location_id)?.name || row.stock_location_id}</td><td className="right">{Number(row.quantity_on_hand).toLocaleString("fr-FR")}</td>
      </tr>)}</tbody></table></div>}
    </section>
  );
}

export async function ExpenseHistoryPanel({ ctx }: { ctx: OrganizationContext }) {
  const { data, error } = await ctx.supabase.from("expenses").select("*")
    .eq("organization_id", ctx.organizationId).order("expense_date", { ascending: false });
  const { data: org, error: orgError } = await ctx.supabase.from("organizations").select("currency")
    .eq("id", ctx.organizationId).single();
  if (error || orgError) throw new Error("Impossible de charger l'historique des dépenses.");
  const rows = data ?? [];
  const currency = org?.currency || "MGA";
  return !rows.length ? <EmptyState title="Aucune dépense" description="Aucune opération comptable n'a encore été enregistrée." /> : (
    <div className="tableWrap"><table><thead><tr><th>Date</th><th>Compte</th><th>Nature</th><th>Description</th><th>Frais entreprise</th><th className="right">Montant</th></tr></thead>
      <tbody>{rows.map((expense: any) => <tr key={expense.id}><td>{expense.expense_date}</td><td>{expense.expense_account_code || expense.category}</td><td>{expense.expense_nature || "expense"}</td><td>{expense.description}</td><td>{Number(expense.fee_company_amount || 0) ? <DisplayAmount amount={expense.fee_company_amount} sourceCurrency={currency} /> : "-"}</td><td className="right">{<DisplayAmount amount={expense.amount} sourceCurrency={currency} />}</td></tr>)}</tbody>
    </table></div>
  );
}

export async function ExpenseComposerPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: accounts }, { data: pcg }, { data: suppliers }] = await Promise.all([
    supabase.from("financial_accounts").select("id,name,type").eq("organization_id", organizationId).eq("is_active", true),
    supabase.from("pcg2005_accounts").select("code,label,kind").in("kind", ["expense", "asset"]).order("code"),
    supabase.from("suppliers").select("id,name").eq("organization_id", organizationId).eq("is_active", true).order("name"),
  ]);
  const accountRows = accounts ?? [];
  const pcgRows = pcg ?? [];
  const supplierRows = suppliers ?? [];
  return (
    <FormDialog title="Nouvelle dépense" buttonLabel="+ Nouvelle dépense">
      <form action={createExpense} className="form">
        <input type="hidden" name="idempotency_key" value={randomUUID()} />
        <div className="field"><label>Description</label><input name="description" required /></div>
        <div className="field"><label>Nature de l'opération</label><select name="expense_nature" defaultValue="expense" required><option value="expense">Charge courante</option><option value="fixed_asset">Immobilisation</option><option value="advance">Avance</option><option value="tax">Impôt ou taxe</option><option value="social">Obligation sociale</option><option value="other">Autre opération</option></select></div>
        <div className="field"><label>Compte PCG de débit</label><select name="category" required><option value="">Sélectionner</option>{pcgRows.map((account: any) => <option key={account.code} value={account.code}>{account.code} - {account.label}</option>)}</select><p className="muted">Le compte est contrôlé contre le plan PCG actif. Aucun code comptable n'est inventé par le formulaire.</p></div>
        <div className="grid2"><div className="field"><label>Montant</label><input name="amount" type="number" min="0.01" step="0.01" required /></div><div className="field"><label>Date</label><input name="expense_date" type="date" required /></div></div>
        <div className="field"><label>Fournisseur, si applicable</label><select name="supplier_id"><option value="">Aucun</option>{supplierRows.map((supplier: any) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></div>
        <div className="field"><label>Référence justificatif</label><input name="document_reference" placeholder="Facture, reçu, transaction..." /></div>
        <div className="field"><label>Compte payé</label><select name="financial_account_id" required><option value="">Sélectionner</option>{accountRows.map((account: any) => <option key={account.id} value={account.id}>{account.name} ({account.type})</option>)}</select></div>
        <div className="field"><label>Prise en charge des frais</label><select name="fee_bearer" defaultValue="none"><option value="none">Aucun frais</option><option value="company">Entreprise</option><option value="client">Client</option><option value="shared">Partagé</option></select></div>
        <div className="grid2"><div className="field"><label>Frais totaux</label><input name="fee_amount" type="number" min="0" step="0.01" defaultValue="0" /></div><div className="field"><label>Part entreprise</label><input name="fee_company_amount" type="number" min="0" step="0.01" defaultValue="0" /></div><div className="field"><label>Part client</label><input name="fee_client_amount" type="number" min="0" step="0.01" defaultValue="0" /></div></div>
        <div className="field"><label>Durée d'utilisation, si immobilisation (mois)</label><input name="useful_life_months" type="number" min="1" step="1" /></div>
        <button className="button primary" disabled={!accountRows.length || !pcgRows.length}>Enregistrer et comptabiliser</button>
      </form>
    </FormDialog>
  );
}

export async function ProcurementOrdersPanel({ ctx, canManage, canExportDocument, canPrintDocument }: { ctx: OrganizationContext; canManage: boolean; canExportDocument: boolean; canPrintDocument: boolean }) {
  const { supabase, organizationId } = ctx;
  const [{ data: orders }, { data: locations }, { data: org }] = await Promise.all([
    supabase.from("purchase_orders").select("id,number,status,order_date,expected_date,currency,total,supplier_id,notes,suppliers(name),purchase_order_lines(id,item_id,description,purchase_purpose,quantity_ordered,quantity_received,unit,unit_price,discount_amount,additional_cost_amount,tax_rate,line_total,beneficiary_customer_id,mandate_confirmed,supplier_document_names_customer,company_bears_goods_risk,exact_cost_supported,mandate_supplier_document_reference,catalog_items(name,sku,tracking_mode),customers(name))")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }),
    supabase.from("stock_locations").select("id,code,name").eq("organization_id", organizationId).eq("is_active", true),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
  ]);
  const orderRows = orders ?? [];
  const locationRows = locations ?? [];
  const currency = org?.currency || "MGA";
  if (!orderRows.length) return <EmptyState title="Aucune commande fournisseur" description="Crée une commande à partir du catalogue général. La commande ne modifie pas le stock physique." />;
  return (
    <div className="tableWrap"><table><thead><tr><th>Commande</th><th>Fournisseur</th><th>État</th><th>Date</th><th className="right">Total</th><th>Lignes / réception</th><th>Document</th></tr></thead>
      <tbody>{(orderRows as any[]).map((order) => <tr key={order.id}><td><strong>{order.number}</strong></td><td>{order.suppliers?.name || "—"}</td><td>{({ draft: "Brouillon", submitted: "En attente", partially_received: "Partiellement reçue", received: "Reçue", cancelled: "Annulée" } as any)[order.status] || order.status}</td><td>{order.order_date}</td><td className="right">{<DisplayAmount amount={Number(order.total)} sourceCurrency={order.currency || currency} />}</td>
        <td><div className="stack">{(order.purchase_order_lines || []).map((line: any) => <div key={line.id}><strong>{line.catalog_items?.name || line.description}</strong> · {Number(line.quantity_received)} / {Number(line.quantity_ordered)} {line.unit}
          {canManage && ["submitted", "partially_received"].includes(order.status) && <FormDialog title={"Réception · " + line.description} buttonLabel="Réceptionner"><form action={postPurchaseReceipt} className="form"><input type="hidden" name="purchase_order_id" value={order.id}/><input type="hidden" name="purchase_order_line_id" value={line.id}/><input type="hidden" name="receipt_request_key" value={randomUUID()}/><div className="field"><label>Quantité reçue maintenant</label><input name="quantity_received" type="number" min="0.0001" max={Number(line.quantity_ordered)-Number(line.quantity_received)} step="0.0001" required/></div><div className="field"><label>Coût unitaire réel</label><input name="unit_cost" type="number" min="0" step="0.01" defaultValue={line.unit_price} required/></div>{line.purchase_purpose !== "customer_mandate" && line.catalog_items?.tracking_mode === "quantity" && <div className="field"><label>Emplacement</label><select name="stock_location_id" defaultValue={locationRows[0]?.id || ""} required>{locationRows.map((location: any) => <option key={location.id} value={location.id}>{location.code} · {location.name}</option>)}</select></div>}<div className="field"><label>Référence bon de livraison fournisseur</label><input name="supplier_delivery_reference" maxLength={160}/></div><button className="button primary" type="submit">Valider la réception</button></form></FormDialog>}
        </div>)}</div></td><td><div className="stack">{canExportDocument && <Link className="button small" href={`/api/purchase-orders/${order.id}/pdf`}>Aperçu PDF</Link>}{canExportDocument && <Link className="button small" href={`/api/purchase-orders/${order.id}/pdf?download=1`}>Télécharger</Link>}{canPrintDocument && <Link className="button small" href={`/api/purchase-orders/${order.id}/pdf?print=1`} target="_blank">Imprimer</Link>}</div></td></tr>)}</tbody>
    </table></div>
  );
}

export async function ProcurementComposerPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: suppliers }, { data: items }, { data: customers }] = await Promise.all([
    supabase.from("suppliers").select("id,name").eq("organization_id", organizationId).order("name"),
    supabase.from("catalog_items").select("id,sku,name,base_unit,tracking_mode,default_purchase_price,default_tax_rate").eq("organization_id", organizationId).eq("is_active", true).order("name"),
    supabase.from("customers").select("id,name").eq("organization_id", organizationId).order("name"),
  ]);
  return <FormDialog title="Nouvelle commande fournisseur" buttonLabel="+ Nouvelle commande"><PurchaseOrderForm suppliers={(suppliers ?? []) as any[]} items={(items ?? []) as any[]} customers={(customers ?? []) as any[]} /></FormDialog>;
}

export async function ProjectsListPanel({ ctx }: { ctx: OrganizationContext }) {
  const { data, error } = await ctx.supabase.from("projects").select("*,customers(name)")
    .eq("organization_id", ctx.organizationId).order("created_at", { ascending: false });
  if (error) throw new Error("Impossible de charger les projets : " + error.message);
  const projects = data ?? [];
  return <div className="section">{projects.length === 0 ? <EmptyState title="Aucun projet" description="Les projets servent à rattacher ventes et coûts à une même mission." /> : (
    <div className="tableWrap"><table><thead><tr><th>Projet</th><th>Client</th><th>Statut</th><th>Marge cible</th></tr></thead><tbody>
      {projects.map((project: any) => <tr key={project.id}><td><b>{project.name}</b><div className="muted">{project.reference || "-"}</div></td><td>{project.customers?.name || "-"}</td><td><span className="badge">{project.status}</span></td><td>{project.target_margin_pct != null ? `${project.target_margin_pct} %` : "-"}</td></tr>)}
    </tbody></table></div>
  )}</div>;
}

export async function ProjectComposerPanel({ ctx, action }: {
  ctx: OrganizationContext;
  action: (formData: FormData) => void | Promise<void>;
}) {
  const { data, error } = await ctx.supabase.from("customers").select("id,name")
    .eq("organization_id", ctx.organizationId).eq("is_active", true).order("name");
  if (error) throw new Error("Impossible de charger les clients actifs : " + error.message);
  const customers = data ?? [];
  return <FormDialog title="Nouveau projet" buttonLabel="+ Nouveau projet"><form action={action} className="form">
    <div className="field"><label>Nom du projet</label><input name="name" required/></div>
    <div className="grid2"><div className="field"><label>Référence</label><input name="reference"/></div>
      <div className="field"><label>Client</label><select name="customer_id"><option value="">Aucun client</option>{customers.map((customer: any)=><option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></div>
      <div className="field"><label>Date de début</label><input type="date" name="start_date"/></div>
      <div className="field"><label>Date de fin prévue</label><input type="date" name="end_date"/></div>
      <div className="field"><label>Marge cible (%)</label><input type="number" step="0.01" min="0" max="100" name="target_margin_pct"/></div>
    </div>
    <div className="field"><label>Notes</label><textarea name="notes"/></div>
    <button className="button primary">Créer le projet</button>
  </form></FormDialog>;
}

export async function AccountingReconciliationPanel({ ctx, currency }: { ctx: OrganizationContext; currency: string }) {
  const { supabase, organizationId } = ctx;
  const [
    { data: invoiceReconciliationRaw, error: invoiceError },
    { data: supplierReconciliationRaw, error: supplierError },
    { data: supplierMatchReconciliationRaw, error: supplierMatchError },
    { data: accountReconciliationRaw, error: accountError },
    { data: payrollReconciliationRaw, error: payrollError },
  ] = await Promise.all([
    supabase.from("magnisa_invoice_reconciliation").select("invoice_id,number,reconciliation_status,payment_difference,allocation_difference").eq("organization_id", organizationId),
    supabase.from("magnisa_supplier_reconciliation").select("supplier_invoice_id,supplier_number,reconciliation_status,payment_difference,allocation_difference").eq("organization_id", organizationId),
    supabase.from("magnisa_supplier_invoice_match_reconciliation").select("supplier_invoice_id,supplier_number,match_status,purchase_order_number,invoice_total,matched_subtotal,unmatched_subtotal,variance_reason").eq("organization_id", organizationId),
    supabase.from("magnisa_account_reconciliation").select("financial_account_id,name,reconciliation_status,balance_difference").eq("organization_id", organizationId),
    supabase.from("magnisa_payroll_reconciliation").select("payslip_id,reconciliation_status,payment_difference").eq("organization_id", organizationId),
  ]);
  const invoiceReconciliation = invoiceReconciliationRaw ?? [];
  const supplierReconciliation = supplierReconciliationRaw ?? [];
  const supplierMatchReconciliation = supplierMatchReconciliationRaw ?? [];
  const accountReconciliation = accountReconciliationRaw ?? [];
  const payrollReconciliation = payrollReconciliationRaw ?? [];
  const errors = [invoiceError, supplierError, supplierMatchError, accountError, payrollError].filter(Boolean);
  if (errors.length) throw new Error("Impossible de charger les rapprochements financiers : " + errors.map((error) => error!.message).join(" ; "));
  const invoiceGaps = invoiceReconciliation.filter((row: any) => row.reconciliation_status !== "ok");
  const supplierGaps = supplierReconciliation.filter((row: any) => row.reconciliation_status !== "ok");
  const supplierMatchGaps = supplierMatchReconciliation.filter((row: any) => row.match_status !== "matched");
  const accountGaps = accountReconciliation.filter((row: any) => row.reconciliation_status !== "ok");
  const payrollGaps = payrollReconciliation.filter((row: any) => row.reconciliation_status !== "ok");
  const reconciliationCount = invoiceGaps.length + supplierGaps.length + supplierMatchGaps.length + accountGaps.length + payrollGaps.length;
  return (
    <section className="card section" aria-label="Rapprochement financier">
      <h2>Rapprochement des données financières</h2>
      <p className="muted">Contrôle indépendant entre soldes stockés et opérations enregistrées. Les écarts ne sont jamais corrigés automatiquement.</p>
      <div className="grid3">
        <div><strong>Factures clients</strong><p>{invoiceReconciliation.length} vérifiées - {invoiceGaps.length} écart(s)</p></div>
        <div><strong>Factures fournisseurs</strong><p>{supplierReconciliation.length} soldes vérifiés - {supplierGaps.length} écart(s)</p><p>{supplierMatchReconciliation.length} rapprochées aux réceptions - {supplierMatchGaps.length} non rapprochée(s) ou avec écart</p></div>
        <div><strong>Comptes financiers</strong><p>{accountReconciliation.length} vérifiés - {accountGaps.length} écart(s)</p></div>
        <div><strong>Bulletins de paie</strong><p>{payrollReconciliation.length} vérifiés - {payrollGaps.length} écart(s)</p></div>
      </div>
      {reconciliationCount > 0 && <div role="alert">
        <p><strong>{reconciliationCount} anomalie(s) à investiguer avant validation comptable.</strong></p>
        <ul>
          {invoiceGaps.map((row: any) => <li key={row.invoice_id}>Facture {row.number} : {row.reconciliation_status} ; écart règlements {<DisplayAmount amount={row.payment_difference} sourceCurrency={currency} />} ; écart solde {<DisplayAmount amount={row.allocation_difference} sourceCurrency={currency} />}</li>)}
          {supplierGaps.map((row: any) => <li key={"payment-" + row.supplier_invoice_id}>Fournisseur {row.supplier_number} : {row.reconciliation_status} ; écart règlements {<DisplayAmount amount={row.payment_difference} sourceCurrency={currency} />}</li>)}
          {supplierMatchGaps.map((row: any) => <li key={"match-" + row.supplier_invoice_id}>Facture fournisseur {row.supplier_number} : {row.match_status} ; commande {row.purchase_order_number || "non liée"} ; reste non rapproché {<DisplayAmount amount={row.unmatched_subtotal} sourceCurrency={currency} />}{row.variance_reason ? " ; motif : " + row.variance_reason : ""}</li>)}
          {accountGaps.map((row: any) => <li key={row.financial_account_id}>Compte {row.name} : {row.reconciliation_status} ; écart {<DisplayAmount amount={row.balance_difference} sourceCurrency={currency} />}</li>)}
          {payrollGaps.map((row: any) => <li key={row.payslip_id}>Bulletin de paie {row.payslip_id} : {row.reconciliation_status} ; écart {<DisplayAmount amount={row.payment_difference} sourceCurrency={currency} />}</li>)}
        </ul>
      </div>}
    </section>
  );
}
