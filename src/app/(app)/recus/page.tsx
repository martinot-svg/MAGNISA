import { DisplayAmount } from "@/components/currency-display-context";
import Link from "next/link";
import { FormDialog } from "@/components/form-dialog";
import { EmptyState } from "@/components/empty-state";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission, requirePermission } from "@/lib/permissions";
import { ensureCustomerPaymentReceiptAction, updateCustomerPaymentReceiptAction } from "@/server/actions/receipts";
import { canDocumentAction } from "@/lib/document-permissions";
import { normalizeMobileMoneyOperator, operatorLabel } from "@/lib/mobile-money-tariffs";

type ReceiptPageProps = { searchParams: Promise<{ creation?: string }> };

export default async function ReceiptsPage({ searchParams }: ReceiptPageProps) {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "treasury.view");
  const query = await searchParams;
  const { supabase, organizationId } = ctx;
  const [receiptResult, paymentResult, organizationResult, canCreate, canExport, canPrint] = await Promise.all([
    supabase.from("customer_payment_receipts")
      .select("id,receipt_number,issued_at,remitter_name,payment_details,payments!inner(id,amount,method,paid_at,reference,status,mobile_operator,customers(name),invoices(number))")
      .eq("organization_id", organizationId)
      .order("issued_at", { ascending: false }),
    supabase.from("payments")
      .select("id,paid_at,amount,method,reference,remitter_name,customers(name),invoices(number)")
      .eq("organization_id", organizationId)
      .not("status", "in", "(cancelled,canceled,reversed,void)")
      .order("paid_at", { ascending: false }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    hasPermission(ctx, "payments.record"),
    canDocumentAction(ctx, "documents.export", "customer_payment"),
    canDocumentAction(ctx, "documents.print", "customer_payment"),
  ]);
  if (receiptResult.error) throw new Error("Impossible de charger les reçus : " + receiptResult.error.message);
  if (paymentResult.error) throw new Error("Impossible de charger les paiements disponibles : " + paymentResult.error.message);
  const currency = organizationResult.data?.currency || "MGA";
  const receipts = receiptResult.data ?? [];
  const payments = paymentResult.data ?? [];

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Reçus</h1>
          <p>Reçus des encaissements, aperçu et téléchargement disponibles même si le remettant reste à compléter.</p>
        </div>
        {canCreate && <FormDialog title="Émettre un reçu pour un paiement existant" buttonLabel="+ Nouveau" buttonClassName="button primary commercial-create-trigger">
          <form action={ensureCustomerPaymentReceiptAction} className="form">
            <p className="muted">Sélectionne un paiement déjà enregistré. Cette opération ne crée jamais un second paiement ; si un reçu existe, son numéro est conservé.</p>
            <div className="field">
              <label htmlFor="receipt-payment">Paiement enregistré</label>
              <select id="receipt-payment" name="payment_id" required defaultValue="">
                <option value="" disabled>Sélectionner un paiement</option>
                {payments.map((payment: any) => {
                  const invoice = Array.isArray(payment.invoices) ? payment.invoices[0] : payment.invoices;
                  const customer = Array.isArray(payment.customers) ? payment.customers[0] : payment.customers;
                  return <option key={payment.id} value={payment.id}>{payment.paid_at} · {invoice?.number || "Sans facture"} · {customer?.name || "Client"} · {<DisplayAmount amount={payment.amount} sourceCurrency={currency} />}</option>;
                })}
              </select>
            </div>
            <div className="field">
              <label htmlFor="receipt-remitter">Nom du remettant</label>
              <input id="receipt-remitter" name="remitter_name" required maxLength={120} placeholder="Nom de la personne qui a remis le paiement" />
            </div>
            <button className="button primary" type="submit" disabled={!payments.length}>Créer ou retrouver le reçu officiel</button>
          </form>
        </FormDialog>}
      </div>
      {query.creation === "confirmee" && <div className="card" role="status">Le reçu officiel est disponible. Son numéro existant a été conservé si le paiement avait déjà un reçu.</div>}
      {!receipts.length ? <EmptyState title="Aucun reçu" description="Les reçus apparaîtront automatiquement après l’enregistrement des paiements." /> : (
        <section className="section">
          <div className="tableWrap"><table>
            <thead><tr><th>N° du reçu</th><th>Date</th><th>Facture</th><th>Client</th><th>Remettant</th><th>Mode</th><th className="right">Montant</th><th>Actions</th></tr></thead>
            <tbody>{receipts.map((receipt: any) => {
              const payment = Array.isArray(receipt.payments) ? receipt.payments[0] : receipt.payments;
              const invoice = Array.isArray(payment?.invoices) ? payment.invoices[0] : payment?.invoices;
              const customer = Array.isArray(payment?.customers) ? payment.customers[0] : payment?.customers;
              const operator = normalizeMobileMoneyOperator(payment?.mobile_operator);
              return <tr key={receipt.id}>
                <td><strong>{receipt.receipt_number}</strong></td>
                <td>{payment?.paid_at || new Date(receipt.issued_at).toLocaleDateString("fr-FR")}</td>
                <td>{invoice?.number || "—"}</td>
                <td>{customer?.name || "—"}</td>
                <td>{receipt.remitter_name || "À compléter"}</td>
                <td>{payment?.method === "mobile_money" ? `Mobile Money · ${operator ? operatorLabel(operator) : "Opérateur non renseigné"}` : payment?.method || "—"}</td>
                <td className="right">{<DisplayAmount amount={payment?.amount || 0} sourceCurrency={currency} />}</td>
                <td><div className="actions">
                  {canCreate && <FormDialog title={`Modifier le reçu ${receipt.receipt_number}`} buttonLabel="Modifier" buttonClassName="button">
                    <form action={updateCustomerPaymentReceiptAction} className="form">
                      <input type="hidden" name="receipt_id" value={receipt.id} />
                      <label htmlFor={`receipt-remitter-${receipt.id}`}>Nom du remettant</label>
                      <input id={`receipt-remitter-${receipt.id}`} name="remitter_name" required maxLength={120} defaultValue={receipt.remitter_name || ""} />
                      <p className="muted">La modification met à jour le paiement et son reçu existant. Le montant et le numéro du reçu restent inchangés.</p>
                      <button className="button primary" type="submit">Enregistrer les modifications</button>
                    </form>
                  </FormDialog>}
                  {canExport && <><Link className="button" href={`/api/payments/${payment.id}/receipt/pdf`}>Aperçu</Link><Link className="button" href={`/api/payments/${payment.id}/receipt/pdf?download=1`}>Télécharger</Link></>}
                  {canPrint && <Link className="button" href={`/api/payments/${payment.id}/receipt/pdf?print=1`} target="_blank">Imprimer</Link>}
                </div></td>
              </tr>;
            })}</tbody>
          </table></div>
        </section>
      )}
    </>
  );
}
