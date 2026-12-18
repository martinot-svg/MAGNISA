import { Suspense } from "react";
import { FormDialog } from "@/components/form-dialog";
import { AccountingLedgerPanel, AccountingReconciliationPanel, CriticalPanelSkeleton } from "@/components/critical-progressive-panels";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { assertPermission, hasPermission, requirePermission } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { EmptyState } from "@/components/empty-state";
import { money } from "@/lib/money";
import { isPcgMappingAllowed, suggestPcgCode } from "@/lib/accounting/pcg-mapping";

type AccountingSupabase = any;

async function loadAccountingJournalSummary(supabase: AccountingSupabase, organizationId: string) {
  return supabase.from("journal_entries")
    .select("id,entry_date,reference,description,status,total_debit,total_credit")
    .eq("organization_id", organizationId).order("entry_date", { ascending: false }).limit(100);
}

async function loadAccountingTrialBalance(supabase: AccountingSupabase, organizationId: string) {
  return Promise.all([
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("pcg2005_trial_balance")
      .select("pcg_code,account_key,account_label,mapping_status,total_debit,total_credit,net_debit")
      .eq("organization_id", organizationId).order("pcg_code"),
    supabase.from("pcg2005_accounts").select("code,label").order("code"),
  ]);
}

async function loadAccountingIntegrityControls(supabase: AccountingSupabase, organizationId: string) {
  return supabase.from("pcg2005_journal_integrity")
    .select("id,reference,integrity_status").eq("organization_id", organizationId)
    .eq("integrity_status", "anomalie").limit(100);
}

async function assignAccountMapping(formData: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "accounting.manage");
  const legacy = String(formData.get("legacy_account_key") || "").trim();
  const code = String(formData.get("pcg_code") || "").trim();
  if (!legacy || !/^[1-7][0-9]{0,5}$/.test(code)) throw new Error("Imputation comptable invalide.");
  const [{ data: existing, error: lineError }, { data: account, error: accountError }] = await Promise.all([
    ctx.supabase.from("journal_entry_lines").select("id")
      .eq("organization_id", ctx.organizationId).eq("account_key", legacy).limit(1),
    ctx.supabase.from("pcg2005_accounts").select("code,kind").eq("code", code).maybeSingle(),
  ]);
  if (lineError || accountError || !existing?.length || !account) {
    throw new Error("Compte source ou compte PCG introuvable pour cette entreprise.");
  }
  if (!isPcgMappingAllowed(legacy, account.kind)) {
    throw new Error("Une dépense historique ne peut pas être imputée à un compte d’immobilisation, de passif ou de capitaux propres par une correspondance générique. Utilise le parcours d’immobilisation avec ses justificatifs.");
  }
  const { error } = await ctx.supabase.from("pcg2005_account_mappings").upsert({
    organization_id: ctx.organizationId,
    legacy_account_key: legacy,
    pcg_code: code,
    updated_by: ctx.user.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "organization_id,legacy_account_key" });
  if (error) throw new Error(error.message);
  revalidatePath("/comptabilite");
}

/**
 * Lecture comptable PCG 2005 (Madagascar).
 * La balance est issue des ecritures en partie double, jamais des seuls flux bancaires.
 * Une cle metier non mappee doit rester visible comme NON_CLASSE.
 */
async function AccountingWorkspace({ searchParams }: { searchParams: Promise<{ ledger_page?: string; ledger_account?: string; reversal_id?: string }> }) {
  const params = await searchParams;
  const rawPage=Number(params.ledger_page ?? "1");
  const ledgerPage=Number.isSafeInteger(rawPage) && rawPage>=1 ? rawPage : 1;
  const ledgerAccount=(params.ledger_account ?? "").trim().slice(0,100);
  const pageSize=100;
  const ctx = await requireOrganization();
  await requirePermission(ctx, "accounting.view");
  const { supabase, organizationId } = ctx;
  const [journalResult, trialBalanceResults, integrityResult] = await Promise.all([
    loadAccountingJournalSummary(supabase, organizationId),
    loadAccountingTrialBalance(supabase, organizationId),
    loadAccountingIntegrityControls(supabase, organizationId),
  ]);
  const { data: entries = [], error: entryError } = journalResult;
  const [
    { data: organization, error: organizationError },
    { data: balance = [], error: balanceError },
    { data: chart = [], error: catalogError },
  ] = trialBalanceResults;
  const { data: anomalies = [], error: integrityError } = integrityResult;

  if (entryError || organizationError || balanceError || integrityError || catalogError) {
    throw new Error("Impossible de charger la comptabilite PCG 2005 : " +
      [entryError, organizationError, balanceError, integrityError, catalogError].filter(Boolean)
        .map(e => e!.message).join(" ; "));
  }

  const canManage = await hasPermission(ctx, "accounting.manage");
  const requestedReversal=String(params.reversal_id||"");
  const reversalId=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedReversal)?requestedReversal:null;
  let reversalPreview: {entry:any;lines:any[]} | null=null;
  if(reversalId){
    const [{data:entry,error:entryPreviewError},{data:lines,error:linesPreviewError}]=await Promise.all([
      supabase.from("journal_entries").select("id,entry_date,reference,status,total_debit,total_credit,description").eq("organization_id",organizationId).eq("id",reversalId).maybeSingle(),
      supabase.from("journal_entry_lines").select("id,account_key,account_label,debit,credit").eq("organization_id",organizationId).eq("journal_entry_id",reversalId).order("id")
    ]);
    if(entryPreviewError||linesPreviewError)throw new Error("Prévisualisation impossible : "+(entryPreviewError?.message||linesPreviewError?.message));
    if(entry && lines)reversalPreview={entry,lines};
  }
  const currency = organization?.currency || "MGA";
  const entryRows = entries ?? [];
  const anomalyRows = anomalies ?? [];
  const rows = balance || [];
  const pcgLabels = new Map<string, string>((chart || []).map((account: any) => [String(account.code), String(account.label)] as [string, string]));
  const unmapped = rows.filter((r: any) => r.mapping_status === "a_mapper");
  const debit = rows.reduce((a: number, r: any) => a + Number(r.total_debit || 0), 0);
  const credit = rows.reduce((a: number, r: any) => a + Number(r.total_credit || 0), 0);
  const balanced = Math.abs(debit - credit) < 0.005;

  return <>
    <div className="pageHead">
      <div>
        <h1>Comptabilite</h1>
        <p>Journal et balance avec correspondance au Plan Comptable General 2005 de Madagascar.</p>
      </div>
    </div>
    {entryRows.length === 0 ? (
      <EmptyState title="Aucune ecriture comptable"
        description="Les ecritures sont produites par les operations metier validees. Aucun chiffre de demonstration n'est ajoute." />
    ) : <>
      <div className="grid3">
        <section className="card">
          <div className="muted">Total debits</div>
          <div className="metric">{money(debit, currency)}</div>
        </section>
        <section className="card">
          <div className="muted">Total credits</div>
          <div className="metric">{money(credit, currency)}</div>
        </section>
        <section className="card">
          <div className="muted">Controle de la partie double</div>
          <div className="metric">{balanced && !anomalyRows.length ? "Equilibree" : "A verifier"}</div>
        </section>
      </div>
      <Suspense fallback={<CriticalPanelSkeleton title="Rapprochements financiers" />}>
        <AccountingReconciliationPanel ctx={ctx} currency={currency} />
      </Suspense>
      {(unmapped.length > 0 || anomalyRows.length > 0) && (
        <section className="card section" role="alert">
          <h2>Points a regulariser avant une cloture</h2>
          {unmapped.length > 0 && <p>{unmapped.length} rubrique(s) sans correspondance PCG : elles restent classees NON_CLASSE et ne doivent pas etre utilisees dans des etats financiers definitifs.</p>}
          {anomalyRows.length > 0 && <p>{anomalyRows.length} ecriture(s) dont les totaux sont incoherents. Verifier les pieces justificatives et la comptabilisation d'origine.</p>}
        </section>
      )}
      {canManage && unmapped.length > 0 && <section className="card section">
        <h2>Imputer les comptes non classes</h2>
        <p className="muted">L'imputation manuelle doit reposer sur une piece justificative et sur la nature economique de la charge.</p>
        {unmapped.map((r: any, index: number) => <FormDialog key={r.account_key + index} title="Affecter un compte comptable" buttonLabel="Confirmer l’imputation"><form action={assignAccountMapping} className="form">
          <input type="hidden" name="legacy_account_key" value={r.account_key} />
          <div className="field"><label>Nom du compte MAGNISA</label><p>{r.account_label || "Compte sans libellé"}</p></div>
          <div className="field"><label>Compte PCG 2005</label><select name="pcg_code" defaultValue={suggestPcgCode(r.account_label || "", r.account_key || "")} required>
            <option value="">Selectionner une imputation justifiee</option>
            {(chart || []).map((account: any) => <option key={account.code} value={account.code}>
              {account.code} - {account.label}
            </option>)}
          </select>{suggestPcgCode(r.account_label || "", r.account_key || "") && <p className="muted">Suggestion MAGNISA : compte {suggestPcgCode(r.account_label || "", r.account_key || "")}. Vérifie la pièce justificative et confirme avant d'enregistrer.</p>}</div>
          <button className="button primary">Confirmer l'imputation</button>
        </form></FormDialog>)}
      </section>}
      <section className="section">
        <h2>Balance PCG 2005 - detail des comptes</h2>
        <p className="muted">Correspondance indicative des comptes internes. Les imputations specifiques restent a valider par le responsable comptable.</p>
        <div className="tableWrap">
          <table>
            <thead><tr><th>Compte PCG</th><th>Intitulé PCG</th><th>Nom du compte MAGNISA</th><th>Source</th><th className="right">Debit</th><th className="right">Credit</th><th className="right">Solde debiteur</th></tr></thead>
            <tbody>{rows.map((r: any, idx: number) => (
              <tr key={r.account_key + ":" + idx}>
                <td>{r.pcg_code === "NON_CLASSE" ? "A mapper" : String(r.pcg_code ?? "")}</td>
                <td>{r.pcg_code === "NON_CLASSE" ? "A determiner" : String(pcgLabels.get(r.pcg_code) || "Intitule PCG introuvable")}</td><td>{r.account_label || "Compte sans libelle"}</td>
                <td>{r.mapping_status}</td>
                <td className="right">{money(r.total_debit, currency)}</td>
                <td className="right">{money(r.total_credit, currency)}</td>
                <td className="right">{money(r.net_debit, currency)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <section className="card section">
        <h2>Prévisualisation de contrepassation (sans enregistrement)</h2>
        <p className="muted">Une contrepassation inverse les débits et crédits sans modifier la pièce originale. Cet aperçu ne crée aucune écriture, ne change aucun statut et n'effectue aucun règlement.</p>
        {reversalPreview ? <>
          <p>Pièce d'origine : <strong>{reversalPreview.entry.reference}</strong> - {reversalPreview.entry.entry_date} - statut : {reversalPreview.entry.status}</p>
          <div className="tableWrap"><table><thead><tr><th>Compte</th><th>Libellé</th><th className="right">Débit correctif</th><th className="right">Crédit correctif</th></tr></thead>
          <tbody>{reversalPreview.lines.map((l:any)=><tr key={l.id}><td>{l.account_key}</td><td>{l.account_label}</td><td className="right">{money(l.credit,currency)}</td><td className="right">{money(l.debit,currency)}</td></tr>)}</tbody>
          </table></div>
          <p><strong>Totaux inversés : débit {money(reversalPreview.lines.reduce((n:number,l:any)=>n+Number(l.credit||0),0),currency)} ; crédit {money(reversalPreview.lines.reduce((n:number,l:any)=>n+Number(l.debit||0),0),currency)}</strong>.</p>
          <p className="muted">Exécution désactivée tant que les clôtures, autorisations et procédures de restauration ne sont pas vérifiées.</p>
        </> : <p>Sélectionne une pièce du journal ci-dessous pour prévisualiser sa contrepassation.</p>}
      </section>
      <Suspense fallback={<CriticalPanelSkeleton title="Grand livre" />}>
        <AccountingLedgerPanel ctx={ctx} ledgerPage={ledgerPage} ledgerAccount={ledgerAccount} pageSize={pageSize} currency={currency} />
      </Suspense>
      <section className="section">
        <h2>Journal des operations</h2>
        <div className="tableWrap"><table>
          <thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Statut</th><th className="right">Debit</th><th className="right">Credit</th></tr></thead>
          <tbody>{entryRows.map((entry: any) => (
            <tr key={entry.id}><td>{entry.entry_date}</td><td>{entry.reference}</td>
              <td>{entry.description} <a href={`/comptabilite?reversal_id=${entry.id}`}>Prévisualiser contrepassation</a></td><td>{entry.status}</td>
              <td className="right">{money(entry.total_debit, currency)}</td>
              <td className="right">{money(entry.total_credit, currency)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
      <p className="muted">La balance constitue un etat de travail. Le bilan, le compte de resultat et les autres etats PCG necessitent la justification des imputations et les operations d'inventaire et de cloture.</p>
    </>}
  </>;
}


export default function AccountingPage(props: any) {
  return (
    <ProgressiveModuleBoundary
      title="Comptabilité"
      description="Journal, balance et rapprochements comptables."
    >
      <AccountingWorkspace {...props} />
    </ProgressiveModuleBoundary>
  );
}
