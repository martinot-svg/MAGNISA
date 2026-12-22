import { DisplayAmount } from "@/components/currency-display-context";
import { randomUUID } from "node:crypto";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import { money } from "@/lib/money";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { InternalTransferForm } from "@/components/internal-transfer-form";
import { TreasuryBankStatementImport } from "@/components/treasury-bank-statement-import";
import { TreasuryAccountDialog } from "@/components/treasury-account-dialog";
import { buildTreasuryForecastProjection } from "@/lib/treasury/forecast-projection";
import { sumActiveTreasuryBalancesForCurrency, treasuryAccountCurrency } from "@/lib/treasury/currency-aggregation";
import treasuryStyles from "@/app/(app)/tresorerie/treasury-responsive.module.css";

type AnyAction = (formData: FormData) => Promise<void>;

export function TreasuryPanelSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <section className="section" aria-busy="true">
      <p className="module-loading-status" role="status">Chargement de cette partie de la trésorerie…</p>
      <div className="grid2">
        <div className="card"><div className="mg-skeleton" style={{ height: 14, width: "45%" }} /><div className="mg-skeleton" style={{ height: 28, width: "62%", marginTop: 14 }} /></div>
        <div className="card"><div className="mg-skeleton" style={{ height: 14, width: "45%" }} /><div className="mg-skeleton" style={{ height: 28, width: "62%", marginTop: 14 }} /></div>
      </div>
      <div className="card" style={{ display: "grid", gap: 16, marginTop: 16 }}>
        {Array.from({ length: rows }, (_, index) => <div key={index} className="mg-skeleton" style={{ height: 16, width: `${88 - index * 9}%` }} />)}
      </div>
    </section>
  );
}

export async function TreasuryForecastPanel({ accounts, organizationCurrency }: { accounts: any[]; organizationCurrency: string }) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  const { data: forecast, error } = await ctx.supabase.rpc("get_treasury_forecast", { p_org: ctx.organizationId, p_horizon_days: 90 });
  if (error) {
    console.error("[tresorerie] Forecast query failed", error.code);
    return <section className="section"><p className="error" role="alert">Les prévisions ne sont pas disponibles pour le moment. Les autres espaces de trésorerie restent consultables.</p></section>;
  }

  const sources = forecast?.sources ?? {};
  const receivables = Array.isArray(forecast?.receivables) ? forecast.receivables : [];
  const supplierPayables = Array.isArray(forecast?.supplier_payables) ? forecast.supplier_payables : [];
  const loanInstallments = Array.isArray(forecast?.loan_installments) ? forecast.loan_installments : [];
  const payroll = Array.isArray(forecast?.payroll_to_schedule) ? forecast.payroll_to_schedule : [];
  const currency = forecast?.currency || organizationCurrency;
  const inflows = receivables.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);
  const outflows = [...supplierPayables, ...loanInstallments].reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);
  const payrollTotal = payroll.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);
  const openingBalance = sumActiveTreasuryBalancesForCurrency(accounts, currency, organizationCurrency);
  const projection = forecast?.as_of_date ? buildTreasuryForecastProjection({
    asOfDate: forecast.as_of_date,
    openingBalance,
    currency,
    receivables,
    supplierPayables,
    loanInstallments,
    unscheduled: payroll,
  }) : null;
  const renderTable = (items: any[], emptyDescription: string) => !items.length
    ? <EmptyState title="Aucune échéance" description={emptyDescription} />
    : <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Échéance</th><th>Référence</th><th>État</th><th>Montant</th></tr></thead><tbody>
      {items.map((item: any, index: number) => <tr key={`${item.source}-${item.reference}-${index}`}><td data-label="Échéance">{item.due_date || "À planifier"}</td><td data-label="Référence">{item.reference || item.source}</td><td data-label="État">{item.due_state === "overdue" ? "En retard" : item.due_state === "unscheduled" ? "Sans date" : "À venir"}</td><td data-label="Montant">{<DisplayAmount amount={item.amount} sourceCurrency={currency} />}</td></tr>)}
    </tbody></table></div>;

  return (
    <section className="section">
      <p className="muted">Échéances des 90 prochains jours et retards connus, calculés à partir des factures et échéanciers enregistrés. Montants dans la devise de référence de l'organisation, sans conversion de devises.</p>
      <div className="grid2">
        <div className="card"><div className="muted">Créances clients ouvertes</div><div className="metric">{<DisplayAmount amount={inflows} sourceCurrency={currency} />}</div></div>
        <div className="card"><div className="muted">Sorties fournisseurs et emprunts</div><div className="metric">{<DisplayAmount amount={outflows} sourceCurrency={currency} />}</div></div>
      </div>
      {Object.values(sources).some((allowed: any) => allowed === false) && <p className="muted">Certaines sources sont masquées selon les autorisations de votre rôle dans l'organisation.</p>}
      {projection && <section className="section" aria-label="Projection indicative du solde de trésorerie">
        <h3>Projection indicative du solde — {projection.currency}</h3>
        <p className="muted">Solde initial : {<DisplayAmount amount={projection.openingBalance} sourceCurrency={projection.currency} />} · Solde projeté à la dernière échéance datée : {<DisplayAmount amount={projection.closingBalance} sourceCurrency={projection.currency} />}. Cette projection additionne les soldes des comptes actifs dans la devise de référence et les échéances autorisées ; elle n'est ni une garantie de paiement ni une conversion de devises.</p>
        {projection.overdueCount > 0 && <p className="muted" role="status">{projection.overdueCount} échéance(s) en retard sont reportées à la date de référence pour rendre le risque visible.</p>}
        {projection.days.length > 0 ? <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Date projetée</th><th>Entrées</th><th>Sorties</th><th>Solde prévisionnel</th><th>Échéances en retard</th></tr></thead><tbody>
          {projection.days.map((day: any) => <tr key={day.date}><td data-label="Date projetée">{day.date}</td><td data-label="Entrées">{<DisplayAmount amount={day.inflows} sourceCurrency={currency} />}</td><td data-label="Sorties">{<DisplayAmount amount={day.outflows} sourceCurrency={currency} />}</td><td data-label="Solde prévisionnel"><strong>{<DisplayAmount amount={day.closingBalance} sourceCurrency={currency} />}</strong></td><td data-label="Échéances en retard">{day.overdueItems || "—"}</td></tr>)}
        </tbody></table></div> : <EmptyState title="Aucune échéance datée" description="Les soldes actuels restent visibles ; les montants sans date ne sont pas projetés arbitrairement." />}
        {projection.unscheduledCount > 0 && <p className="muted">{projection.unscheduledCount} montant(s), soit {<DisplayAmount amount={projection.unscheduledAmount} sourceCurrency={currency} />}, restent hors de la courbe faute de date fiable. Les paies non planifiées sont notamment conservées séparément.</p>}
      </section>}
      <h3>Factures clients ouvertes</h3>
      {sources.customer_invoices ? renderTable(receivables, "Aucune facture client ouverte dans l'horizon sélectionné.") : <p className="muted">Source non accessible : permission de consultation des factures requise.</p>}
      <h3>Factures fournisseurs ouvertes</h3>
      {sources.supplier_invoices ? renderTable(supplierPayables, "Aucune facture fournisseur ouverte dans l'horizon sélectionné.") : <p className="muted">Source non accessible : permission de consultation des fournisseurs requise.</p>}
      <h3>Échéances d'emprunts</h3>
      {sources.loans ? renderTable(loanInstallments, "Aucune échéance d'emprunt ouverte dans l'horizon sélectionné.") : <p className="muted">Source non accessible : permission de consultation financière requise.</p>}
      <h3>Paie validée à planifier</h3>
      {sources.payroll ? <><p className="muted">Montants nets restant à régler, présentés séparément car le module paie ne fournit pas de date de décaissement prévisionnelle.</p><div className="metric">{<DisplayAmount amount={payrollTotal} sourceCurrency={currency} />}</div>{renderTable(payroll, "Aucun bulletin validé restant à payer.")}</> : <p className="muted">Source non accessible : permission de consultation de la paie requise.</p>}
    </section>
  );
}

export async function TreasuryReconciliationPanel({ accounts, organizationCurrency = "MGA" }: { accounts: any[]; organizationCurrency?: string }) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  const { data, error } = await ctx.supabase.from("magnisa_account_reconciliation")
    .select("financial_account_id,name,balance,movements_sum,balance_difference,reconciliation_status")
    .eq("organization_id", ctx.organizationId);
  if (error) {
    console.error("[tresorerie] Reconciliation query failed", error.code);
    return <p className="error" role="alert">Les données de contrôle interne sont actuellement indisponibles.</p>;
  }
  const accountCurrency = (account: any) => treasuryAccountCurrency(account, organizationCurrency);
  const items = data ?? [];
  if (!items.length) return <EmptyState title="Aucun rapprochement disponible" description="Aucune donnée de contrôle à afficher." />;
  return <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Compte</th><th>Solde</th><th>Somme des mouvements</th><th>Écart</th><th>État</th></tr></thead><tbody>
    {items.map((item: any) => <tr key={item.financial_account_id}><td data-label="Compte">{item.name}</td><td data-label="Solde">{<DisplayAmount amount={item.balance} sourceCurrency={accountCurrency(accounts.find((account: any) => account.id === item.financial_account_id))} />}</td><td data-label="Somme des mouvements">{<DisplayAmount amount={item.movements_sum} sourceCurrency={accountCurrency(accounts.find((account: any) => account.id === item.financial_account_id))} />}</td><td data-label="Écart">{<DisplayAmount amount={item.balance_difference} sourceCurrency={accountCurrency(accounts.find((account: any) => account.id === item.financial_account_id))} />}</td><td data-label="État">{item.reconciliation_status || "À contrôler"}</td></tr>)}
  </tbody></table></div>;
}

export async function TreasuryStatementsPanel({ accounts, canImport, importStatement, loadStatementDetails, matchLine, ignoreLine, finalizeStatement }: {
  accounts: any[]; canImport: boolean; importStatement: AnyAction; loadStatementDetails: (statementId: string) => Promise<any>;
  matchLine: AnyAction; ignoreLine: AnyAction; finalizeStatement: AnyAction;
}) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  const { data, error } = await ctx.supabase.from("financial_bank_statements")
    .select("id,financial_account_id,statement_reference,period_start,period_end,currency,opening_balance,closing_balance,status,imported_at")
    .eq("organization_id", ctx.organizationId).order("imported_at", { ascending: false }).limit(100);
  if (error) {
    console.error("[tresorerie] Bank statements query failed", error.code);
    return <p className="error" role="alert">Les relevés bancaires ne sont pas disponibles pour le moment.</p>;
  }
  return <TreasuryBankStatementImport
    accounts={accounts.filter((account: any) => account.is_active && ["bank", "mobile_money"].includes(account.type))}
    statements={data ?? []} canImport={canImport} importStatement={importStatement}
    loadStatementDetails={loadStatementDetails} matchLine={matchLine} ignoreLine={ignoreLine} finalizeStatement={finalizeStatement}
  />;
}

export async function TreasuryTransfersPanel({ accounts, organizationCurrency, recordDebit, confirmCredit }: {
  accounts: any[]; organizationCurrency: string; recordDebit: AnyAction; confirmCredit: AnyAction;
}) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  const { data, error } = await ctx.supabase.from("magnisa_internal_transfers")
    .select("id,magnisa_reference,source_account_id,destination_account_id,transfer_date,received_date,source_debit,destination_credit,operator_fee,source_reference,destination_reference,status")
    .eq("organization_id", ctx.organizationId).order("transfer_date", { ascending: false }).limit(100);
  const accountCurrency = (account: any) => treasuryAccountCurrency(account, organizationCurrency);
  return (
    <section className="section">
      <p className="muted">Enregistre uniquement un débit déjà constaté sur le compte source. Le destinataire n'est crédité dans MAGNISA qu'après confirmation de son crédit réel.</p>
      {error ? <p role="alert" className="error">Le suivi des transferts internes est temporairement indisponible. Aucun nouveau virement ne peut être confirmé depuis cet écran tant que les données ne sont pas accessibles.</p> : <FormDialog title="Enregistrer un virement interne" buttonLabel="+ Enregistrer un virement"><InternalTransferForm action={recordDebit} accounts={accounts.filter((account: any) => account.is_active)} requestKey={randomUUID()} /></FormDialog>}
      <h3>Suivi et confirmation des crédits</h3>
      {error ? <p className="muted" role="status">Le registre des transferts ne peut pas être consulté pour le moment.</p> : !data?.length ? <EmptyState title="Aucun transfert suivi" description="Le premier transfert réel enregistré apparaîtra ici." /> :
        <div className={`card ${treasuryStyles.tableWrap}`}><table className={treasuryStyles.table}><thead><tr><th>Date / référence</th><th>Trajet</th><th>Débit source</th><th>Frais</th><th>Crédit attendu</th><th>État / confirmation</th></tr></thead><tbody>
          {data.map((transfer: any) => <tr key={transfer.id}>
            <td data-label="Date / référence">{transfer.transfer_date}<div><code>{transfer.magnisa_reference || "-"}</code></div><div className="muted">Source : {transfer.source_reference}</div></td>
            <td data-label="Trajet">{accounts.find((account: any) => account.id === transfer.source_account_id)?.name || "Source"} → {accounts.find((account: any) => account.id === transfer.destination_account_id)?.name || "Destination"}</td>
            <td data-label="Débit source">{<DisplayAmount amount={transfer.source_debit} sourceCurrency={accountCurrency(accounts.find((account: any) => account.id === transfer.source_account_id))} />}</td><td data-label="Frais">{<DisplayAmount amount={transfer.operator_fee} sourceCurrency={accountCurrency(accounts.find((account: any) => account.id === transfer.source_account_id))} />}</td><td data-label="Crédit attendu">{<DisplayAmount amount={transfer.destination_credit} sourceCurrency={accountCurrency(accounts.find((account: any) => account.id === transfer.destination_account_id))} />}</td>
            <td data-label="État / confirmation">{transfer.status === "completed" ? <><strong>Crédit confirmé</strong><div className="muted">{transfer.received_date} · {transfer.destination_reference}</div></> :
              <FormDialog title="Confirmer la réception du virement interne" buttonLabel="Confirmer le crédit reçu"><form action={confirmCredit} className="form">
                <strong>En transit</strong><input type="hidden" name="transfer_id" value={transfer.id} />
                <label>Date de réception<input type="date" name="date" min={transfer.transfer_date} required /></label>
                <label>Référence du crédit<input name="reference" required minLength={2} placeholder="Relevé destinataire" /></label>
                <button className="button" type="submit">Confirmer le crédit reçu</button>
              </form></FormDialog>}
            </td>
          </tr>)}
        </tbody></table></div>}
      <h3>Historique des transferts antérieurs</h3>
      <p className="muted">Les anciens transferts déjà comptabilisés restent visibles dans Mouvements. Ils ne sont pas recréés dans le nouveau suivi.</p>
    </section>
  );
}


export async function TreasuryAccountCatalogPanel({ createAccount }: { createAccount: AnyAction }) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "treasury.view");
  const [institutionsResult, locationsResult] = await Promise.all([
    ctx.supabase.from("financial_institutions").select("id,display_name,category,verification_status")
      .eq("country_code", "MG").eq("is_active", true)
      .or(`organization_id.is.null,organization_id.eq.${ctx.organizationId}`).order("display_name"),
    ctx.supabase.from("financial_institution_locations").select("id,institution_id,branch_name,city,region,address,verification_status")
      .eq("is_active", true).or(`organization_id.is.null,organization_id.eq.${ctx.organizationId}`)
      .order("city").order("branch_name"),
  ]);
  if (institutionsResult.error || locationsResult.error) {
    console.error("[tresorerie] Institution catalog query failed", institutionsResult.error?.code, locationsResult.error?.code);
  }
  return <TreasuryAccountDialog createAccount={createAccount} institutions={institutionsResult.data ?? []} locations={locationsResult.data ?? []} />;
}


export function TreasuryWorkspaceSkeleton() {
  return (
    <section className="module-loading" aria-busy="true" aria-labelledby="treasury-loading-title">
      <p className="module-loading-status" role="status">Préparation de l'espace Trésorerie…</p>
      <header className="pageHead"><div><p className="eyebrow">Finance & trésorerie</p><h1 id="treasury-loading-title">TRÉSORERIE</h1><p className="muted">Chargement progressif des comptes et des mouvements…</p></div></header>
      <nav className="module-loading-nav" aria-hidden="true">
        {["Vue générale", "Comptes", "Encaissements", "Décaissements", "Transferts", "Rapprochements", "Prévisions"].map((label, index) => <div key={label} className="mg-skeleton module-loading-nav-item" style={{ height: 42, width: index === 0 ? 142 : 112 }} />)}
      </nav>
      <div className="module-loading-metrics" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => <div className="card module-loading-card" key={index}><div className="mg-skeleton" style={{ height: 12, width: "48%" }} /><div className="mg-skeleton" style={{ height: 30, width: "68%" }} /><div className="mg-skeleton" style={{ height: 10, width: "36%" }} /></div>)}
      </div>
      <div className="card" aria-hidden="true" style={{ display: "grid", gap: 18 }}>
        {Array.from({ length: 5 }, (_, index) => <div key={index} className="mg-skeleton" style={{ height: 16, width: `${92 - index * 10}%` }} />)}
      </div>
    </section>
  );
}
