import { DisplayAmount } from "@/components/currency-display-context";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { ReceiptShareButton } from "@/components/receipt-share-button";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { normalizeMobileMoneyOperator, operatorLabel } from "@/lib/mobile-money-tariffs";

export default async function ReceiptsPage() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "treasury.view");
  const { supabase, organizationId } = ctx;
  const [receiptResult, organizationResult, canExport, canPrint] = await Promise.all([
    supabase.from("customer_payment_receipts")
      .select("id,receipt_number,issued_at,remitter_name,payment_details,payments!inner(id,amount,method,paid_at,reference,status,mobile_operator,customers(name),invoices(number))")
      .eq("organization_id", organizationId)
      .order("issued_at", { ascending: false }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    canDocumentAction(ctx, "documents.export", "customer_payment"),
    canDocumentAction(ctx, "documents.print", "customer_payment"),
  ]);
  if (receiptResult.error) throw new Error("Impossible de charger les reçus : " + receiptResult.error.message);
  const currency = organizationResult.data?.currency || "MGA";
  const receipts = receiptResult.data ?? [];

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Reçus</h1>
          <p>Consultation, aperçu, impression et téléchargement des reçus officiels.</p>
        </div>
      </div>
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
                <td>{receipt.remitter_name || "—"}</td>
                <td>{payment?.method === "mobile_money" ? `Mobile Money · ${operator ? operatorLabel(operator) : "Opérateur non renseigné"}` : payment?.method || "—"}</td>
                <td className="right"><DisplayAmount amount={payment?.amount || 0} sourceCurrency={currency} /></td>
                <td><div className="actions">
                  {canExport && <><Link className="button" href={`/api/payments/${payment.id}/receipt/pdf`}>Aperçu</Link><Link className="button" href={`/api/payments/${payment.id}/receipt/pdf?download=1`}>Télécharger</Link><ReceiptShareButton receiptId={receipt.id} /></>}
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
