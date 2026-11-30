import { randomUUID } from "node:crypto";
import { requirePermission } from "@/lib/permissions";
import { requireOrganization } from "@/lib/current-org";
import { money } from "@/lib/money";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import {
  recordCustomerMandateDisbursement,
  recordCustomerMandateReimbursement,
} from "@/server/actions/mandates";

export default async function CustomerMandatesPage() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "suppliers.view");

  const { supabase, organizationId } = ctx;
  const [
    { data: org },
    { data: linesData, error: linesError },
    { data: disbursementsData, error: disbursementsError },
    { data: accountsData, error: accountsError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("currency")
      .eq("id", organizationId)
      .single(),
    supabase
      .from("purchase_order_lines")
      .select(
        "id,description,quantity_ordered,quantity_received,unit_price,tax_rate,discount_amount,additional_cost_amount,line_total,mandate_confirmed,supplier_document_names_customer,company_bears_goods_risk,exact_cost_supported,mandate_supplier_document_reference,customers(name),purchase_orders!inner(number,supplier_id,suppliers(name))",
      )
      .eq("organization_id", organizationId)
      .eq("purchase_purpose", "customer_mandate")
      .gt("quantity_received", 0)
      .order("created_at", { ascending: false }),
    supabase
      .from("customer_mandate_disbursements")
      .select(
        "id,purchase_order_line_id,customer_id,supplier_id,supplier_document_reference,document_date,amount,disbursed_at,customers(name),suppliers(name),purchase_order_lines(description,purchase_orders(number)),customer_mandate_reimbursements(amount)",
      )
      .eq("organization_id", organizationId)
      .order("disbursed_at", { ascending: false }),
    supabase
      .from("financial_accounts")
      .select("id,name,type")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("name"),
  ]);

  if (linesError) {
    throw new Error("Impossible de charger les lignes de mandats clients : " + linesError.message);
  }
  if (disbursementsError) {
    throw new Error("Impossible de charger les débours clients : " + disbursementsError.message);
  }
  if (accountsError) {
    throw new Error("Impossible de charger les comptes financiers : " + accountsError.message);
  }

  // Supabase returns null when a SELECT has no rows; destructuring defaults
  // only handle undefined, not null. Normalize every collection before use.
  const lines = linesData ?? [];
  const disbursements = disbursementsData ?? [];
  const accounts = accountsData ?? [];
  const currency = org?.currency || "MGA";

  const roundCurrency = (value: number) =>
    Math.round((value + Number.EPSILON) * 100) / 100;
  const disbursedByLine = new Map<string, number>();

  for (const disbursement of disbursements as any[]) {
    disbursedByLine.set(
      disbursement.purchase_order_line_id,
      (disbursedByLine.get(disbursement.purchase_order_line_id) || 0) +
        Number(disbursement.amount || 0),
    );
  }

  const eligible = (lines as any[])
    .map((line: any) => {
      const quantity = Number(line.quantity_received);
      const ordered = Number(line.quantity_ordered);
      const gross = roundCurrency(quantity * Number(line.unit_price));
      const discount = roundCurrency(
        (Number(line.discount_amount || 0) * quantity) / ordered,
      );
      const additional = roundCurrency(
        (Number(line.additional_cost_amount || 0) * quantity) / ordered,
      );
      const base = roundCurrency(gross - discount + additional);
      const tax = roundCurrency(
        (base * Number(line.tax_rate || 0)) / 100,
      );
      const expected = roundCurrency(base + tax);

      return {
        ...line,
        expected,
        remainingToDisburse: roundCurrency(
          expected - (disbursedByLine.get(line.id) || 0),
        ),
      };
    })
    .filter(
      (line: any) =>
        line.mandate_confirmed &&
        line.supplier_document_names_customer &&
        !line.company_bears_goods_risk &&
        line.exact_cost_supported &&
        line.mandate_supplier_document_reference &&
        line.remainingToDisburse > 0.01,
    );

  return (
    <>
      <div className="pageHead">
        <div>
          <p className="eyebrow">Achats pour compte de tiers</p>
          <h1>Mandats clients</h1>
          <p>
            Les achats sous mandat restent la propriété du client. Les débours
            payés par l’entreprise sont suivis en créance client, puis soldés
            par remboursement.
          </p>
        </div>
        <div className="actions">
          <a className="button secondary" href="/approvisionnements">
            Voir les approvisionnements
          </a>
        </div>
      </div>

      <div className="section">
        <h2>Pièces mandatées à régler</h2>
        {eligible.length === 0 ? (
          <EmptyState
            title="Aucun débours mandaté à enregistrer"
            description="Une ligne apparaît ici après réception et validation des justificatifs du mandat client."
          />
        ) : (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Fournisseur</th>
                  <th>Commande</th>
                  <th>Pièce fournisseur</th>
                  <th>Coût exact</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {eligible.map((line: any) => {
                  const order = line.purchase_orders;
                  const supplier = order?.suppliers;
                  const customer = line.customers;

                  return (
                    <tr key={line.id}>
                      <td>{customer?.name || "Client"}</td>
                      <td>{supplier?.name || "Fournisseur"}</td>
                      <td>{order?.number || "—"}</td>
                      <td>{line.mandate_supplier_document_reference}</td>
                      <td>
                        <div>{money(line.expected, currency)} total</div>
                        <strong>
                          {money(line.remainingToDisburse, currency)} à régler
                        </strong>
                      </td>
                      <td>
                        {accounts.length > 0 ? (
                          <FormDialog
                            title={
                              "Régler le débours mandaté · " +
                              (order?.number || "")
                            }
                            buttonLabel="Payer le fournisseur"
                          >
                            <form
                              action={recordCustomerMandateDisbursement}
                              className="form"
                            >
                              <input
                                type="hidden"
                                name="purchase_order_line_id"
                                value={line.id}
                              />
                              <input
                                type="hidden"
                                name="request_key"
                                value={randomUUID()}
                              />
                              <div className="field">
                                <label>
                                  Référence exacte de la facture fournisseur au
                                  nom du client
                                </label>
                                <input
                                  name="supplier_document_reference"
                                  defaultValue={
                                    line.mandate_supplier_document_reference
                                  }
                                  required
                                  maxLength={160}
                                />
                              </div>
                              <div className="grid2">
                                <div className="field">
                                  <label>Date de la pièce</label>
                                  <input
                                    name="document_date"
                                    type="date"
                                    required
                                  />
                                </div>
                                <div className="field">
                                  <label>Montant du paiement TTC</label>
                                  <input
                                    name="amount"
                                    type="number"
                                    min="0.01"
                                    max={line.remainingToDisburse}
                                    step="0.01"
                                    defaultValue={line.remainingToDisburse}
                                    required
                                  />
                                </div>
                                <div className="field">
                                  <label>Compte de décaissement</label>
                                  <select
                                    name="financial_account_id"
                                    required
                                  >
                                    {accounts.map((account: any) => (
                                      <option
                                        key={account.id}
                                        value={account.id}
                                      >
                                        {account.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="field">
                                  <label>Date du paiement</label>
                                  <input
                                    name="disbursed_at"
                                    type="date"
                                    required
                                  />
                                </div>
                              </div>
                              <p className="muted">
                                Le montant ne peut pas dépasser le coût exact
                                restant de la quantité reçue. Plusieurs
                                règlements partiels du même justificatif sont
                                autorisés. Le paiement débite le compte 467 au
                                nom du client, pas les charges ni le stock de
                                l’entreprise.
                              </p>
                              <button className="button primary">
                                Enregistrer le débours et le paiement
                              </button>
                            </form>
                          </FormDialog>
                        ) : (
                          <span className="muted">
                            Aucun compte financier actif
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="section">
        <h2>Débours payés et remboursements clients</h2>
        {disbursements.length === 0 ? (
          <EmptyState
            title="Aucun débours payé"
            description="Les paiements fournisseur pour compte client seront suivis ici."
          />
        ) : (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Fournisseur</th>
                  <th>Pièce</th>
                  <th>Payé par l’entreprise</th>
                  <th>Remboursé</th>
                  <th>Solde client</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(disbursements as any[]).map((disbursement: any) => {
                  const reimbursed = (
                    disbursement.customer_mandate_reimbursements || []
                  ).reduce(
                    (sum: number, reimbursement: any) =>
                      sum + Number(reimbursement.amount),
                    0,
                  );
                  const balance = Math.max(
                    0,
                    Number(disbursement.amount) - reimbursed,
                  );

                  return (
                    <tr key={disbursement.id}>
                      <td>
                        {disbursement.customers?.name || "Client"}
                      </td>
                      <td>
                        {disbursement.suppliers?.name || "Fournisseur"}
                      </td>
                      <td>{disbursement.supplier_document_reference}</td>
                      <td>{money(Number(disbursement.amount), currency)}</td>
                      <td>{money(reimbursed, currency)}</td>
                      <td>{money(balance, currency)}</td>
                      <td>
                        {balance > 0 && accounts.length > 0 ? (
                          <FormDialog
                            title="Enregistrer le remboursement client"
                            buttonLabel="Remboursement"
                          >
                            <form
                              action={recordCustomerMandateReimbursement}
                              className="form"
                            >
                              <input
                                type="hidden"
                                name="disbursement_id"
                                value={disbursement.id}
                              />
                              <input
                                type="hidden"
                                name="request_key"
                                value={randomUUID()}
                              />
                              <div className="grid2">
                                <div className="field">
                                  <label>Montant remboursé</label>
                                  <input
                                    name="amount"
                                    type="number"
                                    min="0.01"
                                    max={balance}
                                    step="0.01"
                                    defaultValue={balance}
                                    required
                                  />
                                </div>
                                <div className="field">
                                  <label>Date</label>
                                  <input
                                    name="reimbursement_date"
                                    type="date"
                                    required
                                  />
                                </div>
                                <div className="field">
                                  <label>Compte d’encaissement</label>
                                  <select
                                    name="financial_account_id"
                                    required
                                  >
                                    {accounts.map((account: any) => (
                                      <option
                                        key={account.id}
                                        value={account.id}
                                      >
                                        {account.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="field">
                                  <label>Référence</label>
                                  <input name="reference" maxLength={160} />
                                </div>
                              </div>
                              <p className="muted">
                                Le remboursement crédite le compte 467 du
                                client et augmente le compte financier. Le
                                montant ne peut pas dépasser le solde dû.
                              </p>
                              <button className="button primary">
                                Enregistrer le remboursement
                              </button>
                            </form>
                          </FormDialog>
                        ) : (
                          <span className="badge">
                            {balance <= 0 ? "Soldé" : "En attente"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
