import { DisplayAmount } from "@/components/currency-display-context";
import Link from "next/link";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission } from "@/lib/permissions";
import { estimateMvolaFee, MVOLA_RATE_VERSION } from "@/lib/mvola-tariffs";
import treasuryStyles from "../../treasury-responsive.module.css";

type Movement = {
  id: string;
  transaction_date: string;
  created_at: string;
  amount: number;
  kind: string;
  source_type: string | null;
  source_id: string | null;
  reference: string | null;
  description: string | null;
};

type PaymentInfo = {
  id: string;
  reference: string | null;
  mvola_withdrawal_fee_option: string | null;
  mvola_fee_reimbursement: number | null;
  invoices: { number: string } | { number: string }[] | null;
  customers: { name: string } | { name: string }[] | null;
};

function itemLabel(entry: Movement) {
  if (entry.source_type === "mvola_fee_contribution") return "Remboursement frais MVola";
  if (entry.source_type === "payment" || entry.kind === "customer_payment") return "Encaissement de facture";
  if (entry.kind === "transfer_in") return "Transfert entrant";
  if (entry.kind === "transfer_out") return "Transfert sortant";
  if (entry.kind === "expense") return "Dépense / charge";
  return entry.description || entry.kind || "Mouvement financier";
}

function relatedName<T extends Record<string, string>>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

async function AccountStatementWorkspace({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "treasury.view");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  const { supabase, organizationId } = ctx;
  const [{ data: account, error: accountError }, { data: org }] = await Promise.all([
    supabase.from("financial_accounts")
      .select("id,name,type,balance,is_active,details")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
  ]);
  if (accountError) throw new Error(accountError.message);
  if (!account) notFound();

  const { data: rawMovements, error: movementsError } = await supabase
    .from("financial_transactions")
    .select("id,transaction_date,created_at,amount,kind,source_type,source_id,reference,description")
    .eq("organization_id", organizationId)
    .eq("financial_account_id", id)
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(201);
  if (movementsError) throw new Error(movementsError.message);

  const capped = (rawMovements ?? []).length > 200;
  const movements = ((rawMovements ?? []).slice(0, 200)) as Movement[];
  const paymentIds = [...new Set(movements.filter((m) => (m.source_type === "payment" || m.source_type === "mvola_fee_contribution") && m.source_id).map((m) => m.source_id!))];
  const paymentById = new Map<string, PaymentInfo>();
  if (paymentIds.length) {
    const { data: payments, error: paymentError } = await supabase
      .from("payments")
      .select("id,reference,mvola_withdrawal_fee_option,mvola_fee_reimbursement,invoices(number),customers(name)")
      .eq("organization_id", organizationId).in("id", paymentIds);
    if (paymentError) throw new Error(paymentError.message);
    for (const payment of (payments ?? []) as PaymentInfo[]) paymentById.set(payment.id, payment);
  }

  // Les indicateurs Mobile Money couvrent l'ensemble des mouvements, pas uniquement les 200 affichés.
  let mobileCredits = 0;
  let mobileDebits = 0;
  let mobileFees = 0;
  let mobileFeeCount = 0;
  let mobileReimbursements = 0;
  let mobileReimbursementCount = 0;
  if (account.type === "mobile_money") {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: page, error: totalError } = await supabase
        .from("financial_transactions")
        .select("amount,kind,source_type")
        .eq("organization_id", organizationId)
        .eq("financial_account_id", id)
        .range(offset, offset + pageSize - 1);
      if (totalError) throw new Error(totalError.message);
      for (const entry of page ?? []) {
        const amount = Number(entry.amount);
        if (amount > 0) mobileCredits += amount;
        if (amount > 0 && entry.source_type === "mvola_fee_contribution") {
          mobileReimbursements += amount;
          mobileReimbursementCount++;
        }
        if (amount < 0) mobileDebits += -amount;
        // Seuls les frais opérateur explicitement catégorisés sont des frais.
        // Les remboursements client (mvola_fee_contribution) en sont exclus.
        if (amount < 0 && (
          entry.kind === "mobile_money_fee" ||
          entry.kind === "operator_fee" ||
          entry.source_type === "mobile_money_fee" ||
          entry.source_type === "operator_fee" ||
          entry.source_type === "mvola_fee"
        )) {
          mobileFees += -amount;
          mobileFeeCount++;
        }
      }
      if ((page ?? []).length < pageSize) break;
    }
  }
  const accountCurrency = (account.details && typeof account.details === "object" &&
    "currency" in account.details && typeof account.details.currency === "string" &&
    /^[A-Z]{3}$/.test(account.details.currency))
    ? account.details.currency : (org?.currency || "MGA");
  const mobileOperator = ["MVola", "Orange Money", "Airtel Money"].includes(account.name)
    ? account.name : "Mobile Money";
  const mvolaCategory = account.details && typeof account.details === "object" &&
    "account_type" in account.details && typeof account.details.account_type === "string"
    ? account.details.account_type : null;
  const mvolaCategoryLabel = mvolaCategory === "personal" ? "Particulier" : mvolaCategory === "business" ? "Entreprise" : mvolaCategory === "merchant" ? "Marchand" : "Catégorie non définie";
  const currency = org?.currency || "MGA";
  const credits = movements.reduce((sum, movement) => sum + Math.max(0, Number(movement.amount)), 0);
  const debits = movements.reduce((sum, movement) => sum + Math.max(0, -Number(movement.amount)), 0);

  return (
    <>
      <div className="pageHead">
        <div>
          <Link href="/tresorerie">← Retour à la trésorerie</Link>
          <h1>Relevé du compte : {account.name}</h1>
          <p>{account.type === "mobile_money" ? "Historique Mobile Money" : "Historique financier"} - mouvements réellement enregistrés.</p>
        </div>
      </div>

      {account.type === "mobile_money" && (
        <section className="section" aria-label="Gestion Mobile Money - Trésorerie">
          <div className="pageHead">
            <div>
              <h2>Compte {mobileOperator} · {mvolaCategoryLabel}</h2>
              <p>Gestion Mobile Money - Trésorerie</p>
            </div>
            <span className="muted">{account.is_active ? "Compte actif" : "Compte inactif"}</span>
          </div>
          <div className="grid2">
            <div className="card"><h3>Solde disponible</h3><div className="metric">{<DisplayAmount amount={account.balance} sourceCurrency={accountCurrency} />}</div></div>
            <div className="card"><h3>Total encaissé</h3><div className="metric">{<DisplayAmount amount={mobileCredits} sourceCurrency={accountCurrency} />}</div></div>
            <div className="card"><h3>Total décaissé</h3><div className="metric">{<DisplayAmount amount={mobileDebits} sourceCurrency={accountCurrency} />}</div></div>
            <div className="card"><h3>Frais Mobile Money perçus</h3><div className="metric">{<DisplayAmount amount={mobileReimbursements} sourceCurrency={accountCurrency} />}</div>
              <p className="muted">Remboursements réellement encaissés des clients, indépendamment de tout retrait.</p>
            </div>
          </div>
          <section className="card">
            <h3>Suivi des frais et remboursements</h3>
            <div className="field"><span className="muted">Remboursements clients encaissés ({mobileReimbursementCount} opération(s))</span><strong>{<DisplayAmount amount={mobileReimbursements} sourceCurrency={accountCurrency} />}</strong></div>
            <div className="field"><span className="muted">Frais opérateur effectivement enregistrés ({mobileFeeCount} opération(s))</span><strong>{<DisplayAmount amount={mobileFees} sourceCurrency={accountCurrency} />}</strong></div>
            <p className="muted">Les remboursements encaissés ne constituent pas des charges MVola. Sans frais de retrait constatés et opérations rapprochées, ils restent à justifier et à affecter comptablement ; MAGNISA ne crée aucun retrait automatiquement.</p>
          </section>
          <p className="muted">Indicateurs calculés automatiquement sur tous les mouvements du compte. Les frais remboursés par les clients ne sont pas comptés comme frais opérateur.</p>
        </section>
      )}

      {account.type !== "mobile_money" && <div className="grid2">
        <section className="card">
          <h2>Solde du compte</h2>
          <div className="metric">{<DisplayAmount amount={account.balance} sourceCurrency={currency} />}</div>
          <p className="muted">{account.type === "mobile_money" ? "Mobile Money" : account.type} - {account.is_active ? "Actif" : "Inactif"}</p>
        </section>
        <section className="card">
          <h2>Mouvements affichés</h2>
          <div className="field"><span className="muted">Entrées</span><strong>{<DisplayAmount amount={credits} sourceCurrency={currency} />}</strong></div>
          <div className="field"><span className="muted">Sorties</span><strong>{<DisplayAmount amount={debits} sourceCurrency={currency} />}</strong></div>
          <small>Totaux calculés sur les {movements.length} derniers mouvements affichés, pas nécessairement sur toute la vie du compte.</small>
        </section>
      </div>}

      <section className="card section">
        <h2>Historique des transactions</h2>
        {capped && <p className="muted">Les 200 mouvements les plus récents sont affichés. Les opérations antérieures ne sont pas incluses dans les totaux ci-dessus.</p>}
        {!movements.length ? (
          <p className="muted">Aucun mouvement enregistré sur ce compte.</p>
        ) : (
          <div className={treasuryStyles.tableWrap}>
            <table className={treasuryStyles.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Opération</th>
                  <th>Facture / client</th>
                  <th>Frais MVola</th>
                  <th>Référence</th>
                  <th className="right">Entrée</th>
                  <th className="right">Sortie</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((entry) => {
                  const payment = (entry.source_type === "payment" || entry.source_type === "mvola_fee_contribution") && entry.source_id
                    ? paymentById.get(entry.source_id)
                    : undefined;
                  const invoice = payment ? relatedName(payment.invoices) : null;
                  const customer = payment ? relatedName(payment.customers) : null;
                  const detail = [invoice?.number, customer?.name].filter(Boolean).join(" · ");
                  const feeLabel = account.name.trim().toLowerCase() === "mvola" && payment
                    ? entry.source_type === "mvola_fee_contribution"
                      ? "Remboursement encaissé (sans retrait constaté)"
                      : payment.mvola_withdrawal_fee_option === "with_fees"
                        ? <>Client : <DisplayAmount amount={payment.mvola_fee_reimbursement ?? 0} sourceCurrency={accountCurrency} /> remboursés · Tarif retrait estimé : {(() => { const fee=estimateMvolaFee("withdrawal",Number(entry.amount)); return fee===null?"non disponible":<DisplayAmount amount={fee} sourceCurrency={accountCurrency}/>; })()} ({MVOLA_RATE_VERSION})</>
                        : payment.mvola_withdrawal_fee_option === "without_fees"
                          ? "Sans remboursement du client"
                          : "Non renseigné"
                    : "-";
                  const amount = Number(entry.amount);
                  return (
                    <tr key={entry.id}>
                      <td data-label="Date">{entry.transaction_date}</td>
                      <td data-label="Opération">{itemLabel(entry)}{entry.description && <div className="muted">{entry.description}</div>}</td>
                      <td data-label="Facture / client">{detail || "-"}</td>
                      <td data-label="Frais MVola">{feeLabel}</td>
                      <td data-label="Référence">{payment?.reference || entry.reference || "-"}</td>
                      <td data-label="Entrée" className="right">{amount > 0 ? <DisplayAmount amount={amount} sourceCurrency={currency} /> : "-"}</td>
                      <td data-label="Sortie" className="right">{amount < 0 ? <DisplayAmount amount={-amount} sourceCurrency={currency} /> : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {account.type === "mobile_money" && (
          <p className="muted">
            Les remboursements réellement encaissés apparaissent comme mouvements distincts, liés aux factures.
            Les frais estimés ne sont pas débités automatiquement : seuls les mouvements enregistrés figurent ici.
          </p>
        )}
      </section>
    </>
  );
}


export default function AccountStatementPage(props: any) { return <ProgressiveModuleBoundary title="Tresorerie Comptes" description="Chargement progressif de cette vue."><AccountStatementWorkspace {...props} /></ProgressiveModuleBoundary>; }
