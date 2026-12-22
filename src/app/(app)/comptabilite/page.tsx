import { DisplayAmount } from "@/components/currency-display-context";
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

type AccountingSearchParams = { [key: string]: string | undefined; ledger_page?: string; ledger_account?: string; reversal_id?: string; journal_page?: string; integrity_page?: string };
function safePage(value: string | undefined) {
  const page = Number(value ?? "1");
  return Number.isSafeInteger(page) && page >= 1 ? Math.min(page, 100000) : 1;
}
function accountingPageHref(params: AccountingSearchParams, key: string, page: number) {
  const next = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) next.set(name, value);
  next.set(key, String(page));
  return "/comptabilite?" + next.toString();
}
function accountingReversalHref(params: AccountingSearchParams, entryId: string) {
  const next = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value && name !== "reversal_id") next.set(name, value);
  next.set("reversal_id", entryId);
  return "/comptabilite?" + next.toString();
}
function AccountingPagination({ params, pageKey, page, count, pageSize }: { params: AccountingSearchParams; pageKey: string; page: number; count: number | null; pageSize: number }) {
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / pageSize));
  return <nav className="actions" aria-label="Pagination comptable"><span className="muted">Page {page} / {totalPages} · {count ?? 0} lignes</span>{page > 1 && <a className="button small" href={accountingPageHref(params, pageKey, page - 1)}>Précédent</a>}{page < totalPages && <a className="button small" href={accountingPageHref(params, pageKey, page + 1)}>Suivant</a>}</nav>;
}

async function assignAccountMapping(formData: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await assertPermission(ctx, "accounting.manage");
  const legacy = String(formData.get("legacy_account_key") || "").trim();
  const code = String(formData.get("pcg_code") || "").trim();
  if (!legacy || !/^[1-7][0-9]{0,5}$/.test(code)) throw new Error("Imputation comptable invalide.");
  const [{ data: existing, error: lineError }, { data: account, error: accountError }] = await Promise.all([
    ctx.supabase.from("journal_entry_lines").select("id").eq("organization_id", ctx.organizationId).eq("account_key", legacy).limit(1),
    ctx.supabase.from("pcg2005_accounts").select("code,kind").eq("code", code).maybeSingle(),
  ]);
  if (lineError || accountError || !existing?.length || !account) throw new Error("Compte source ou compte PCG introuvable pour cette entreprise.");
  if (!isPcgMappingAllowed(legacy, account.kind)) throw new Error("Une dépense historique ne peut pas être imputée à un compte d’immobilisation, de passif ou de capitaux propres par une correspondance générique. Utilise le parcours d’immobilisation avec ses justificatifs.");
  const { error } = await ctx.supabase.from("pcg2005_account_mappings").upsert({
    organization_id: ctx.organizationId, legacy_account_key: legacy, pcg_code: code,
    updated_by: ctx.user.id, updated_at: new Date().toISOString(),
  }, { onConflict: "organization_id,legacy_account_key" });
  if (error) throw new Error(error.message);
  revalidatePath("/comptabilite");
}

async function AccountingTrialBalancePanel({ ctx }: { ctx: any }) {
  await requirePermission(ctx, "accounting.view");
  const { data: organization, error: organizationError } = await ctx.supabase.from("organizations").select("currency").eq("id", ctx.organizationId).single();
  const [{ data: balance = [], error: balanceError }, { data: chart = [], error: catalogError }] = await Promise.all([
    ctx.supabase.from("pcg2005_trial_balance").select("pcg_code,account_key,account_label,mapping_status,total_debit,total_credit,net_debit").eq("organization_id", ctx.organizationId).order("pcg_code"),
    ctx.supabase.from("pcg2005_accounts").select("code,label").order("code"),
  ]);
  if (organizationError || balanceError || catalogError) throw new Error("Impossible de charger la balance PCG : " + [organizationError, balanceError, catalogError].filter(Boolean).map((error: any) => error.message).join(" ; "));
  const canManage = await hasPermission(ctx, "accounting.manage");
  const currency = organization?.currency || "MGA";
  const rows = balance ?? [];
  const pcgLabels = new Map<string, string>((chart ?? []).map((account: any) => [String(account.code), String(account.label)] as [string, string]));
  const unmapped = rows.filter((row: any) => row.mapping_status === "a_mapper");
  const debit = rows.reduce((sum: number, row: any) => sum + Number(row.total_debit || 0), 0);
  const credit = rows.reduce((sum: number, row: any) => sum + Number(row.total_credit || 0), 0);
  const balanced = Math.abs(debit - credit) < 0.005;
  return <>
    <div className="grid3">
      <section className="card"><div className="muted">Total débits</div><div className="metric">{<DisplayAmount amount={debit} sourceCurrency={currency} />}</div></section>
      <section className="card"><div className="muted">Total crédits</div><div className="metric">{<DisplayAmount amount={credit} sourceCurrency={currency} />}</div></section>
      <section className="card"><div className="muted">Contrôle de la partie double</div><div className="metric">{balanced ? "Équilibrée" : "À vérifier"}</div></section>
    </div>
    {unmapped.length > 0 && <section className="card section" role="alert"><h2>Comptes à régulariser avant clôture</h2><p>{unmapped.length} rubrique(s) sans correspondance PCG restent classées NON_CLASSE et ne doivent pas être utilisées dans des états financiers définitifs.</p></section>}
    {canManage && unmapped.length > 0 && <section className="card section">
      <h2>Imputer les comptes non classés</h2><p className="muted">L’imputation manuelle doit reposer sur une pièce justificative et la nature économique de la charge.</p>
      {unmapped.map((row: any, index: number) => <FormDialog key={row.account_key + index} title="Affecter un compte comptable" buttonLabel="Confirmer l’imputation"><form action={assignAccountMapping} className="form">
        <input type="hidden" name="legacy_account_key" value={row.account_key}/><div className="field"><label>Nom du compte MAGNISA</label><p>{row.account_label || "Compte sans libellé"}</p></div>
        <div className="field"><label>Compte PCG 2005</label><select name="pcg_code" defaultValue={suggestPcgCode(row.account_label || "", row.account_key || "")} required><option value="">Sélectionner une imputation justifiée</option>{(chart ?? []).map((account: any) => <option key={account.code} value={account.code}>{account.code} - {account.label}</option>)}</select>{suggestPcgCode(row.account_label || "", row.account_key || "") && <p className="muted">Suggestion MAGNISA : compte {suggestPcgCode(row.account_label || "", row.account_key || "")}. Vérifie la pièce justificative avant d’enregistrer.</p>}</div>
        <button className="button primary">Confirmer l’imputation</button>
      </form></FormDialog>)}
    </section>}
    <section className="section"><h2>Balance PCG 2005 — détail des comptes</h2><p className="muted">Correspondance indicative des comptes internes. Les imputations spécifiques restent à valider par le responsable comptable.</p>
      <div className="tableWrap"><table><thead><tr><th>Compte PCG</th><th>Intitulé PCG</th><th>Compte MAGNISA</th><th>Source</th><th className="right">Débit</th><th className="right">Crédit</th><th className="right">Solde débiteur</th></tr></thead>
      <tbody>{rows.map((row: any, index: number) => <tr key={row.account_key + ":" + index}><td>{row.pcg_code === "NON_CLASSE" ? "À mapper" : row.pcg_code}</td><td>{row.pcg_code === "NON_CLASSE" ? "À déterminer" : (pcgLabels.get(row.pcg_code) || "Intitulé PCG introuvable")}</td><td>{row.account_label || "Compte sans libellé"}</td><td>{row.mapping_status}</td><td className="right">{<DisplayAmount amount={row.total_debit} sourceCurrency={currency} />}</td><td className="right">{<DisplayAmount amount={row.total_credit} sourceCurrency={currency} />}</td><td className="right">{<DisplayAmount amount={row.net_debit} sourceCurrency={currency} />}</td></tr>)}</tbody></table></div>
    </section>
    <p className="muted">La balance constitue un état de travail. Les états financiers définitifs nécessitent la justification des imputations et les opérations d’inventaire et de clôture.</p>
  </>;
}

async function AccountingIntegrityPanel({ ctx, params }: { ctx: any; params: AccountingSearchParams }) {
  const page = safePage(params.integrity_page), pageSize = 50;
  const { data, error, count } = await ctx.supabase.from("pcg2005_journal_integrity").select("id,reference,integrity_status", { count: "exact" }).eq("organization_id", ctx.organizationId).eq("integrity_status", "anomalie").order("id", { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw new Error("Impossible de charger les contrôles d’intégrité comptable : " + error.message);
  const rows = data ?? [];
  return <section className="card section" aria-live="polite"><h2>Contrôles d’intégrité du journal</h2>{rows.length ? <><p role="alert">{count ?? rows.length} écriture(s) signalée(s) comme anomalie(s). Les contrôles sont affichés indépendamment du journal et de la balance.</p><ul>{rows.map((row: any) => <li key={row.id}>{row.reference || row.id} — {row.integrity_status}</li>)}</ul></> : <p>Aucune anomalie détectée sur cette page de contrôle.</p>}<AccountingPagination params={params} pageKey="integrity_page" page={page} count={count} pageSize={pageSize}/></section>;
}

async function AccountingJournalPanel({ ctx, currency, params }: { ctx: any; currency: string; params: AccountingSearchParams }) {
  const page = safePage(params.journal_page), pageSize = 100;
  const { data, error, count } = await ctx.supabase.from("journal_entries").select("id,entry_date,reference,description,status,total_debit,total_credit", { count: "exact" }).eq("organization_id", ctx.organizationId).order("entry_date", { ascending: false }).order("id", { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw new Error("Impossible de charger le journal comptable : " + error.message);
  const rows = data ?? [];
  return <section className="section"><h2>Journal des opérations</h2>{!rows.length ? <EmptyState title="Aucune écriture comptable" description="Les écritures sont produites par les opérations métier validées. Aucun chiffre de démonstration n’est ajouté."/> : <div className="tableWrap"><table><thead><tr><th>Date</th><th>Référence</th><th>Description</th><th>Statut</th><th className="right">Débit</th><th className="right">Crédit</th></tr></thead><tbody>{rows.map((entry: any) => <tr key={entry.id}><td>{entry.entry_date}</td><td>{entry.reference}</td><td>{entry.description} <a href={accountingReversalHref(params, entry.id)}>Prévisualiser contrepassation</a></td><td>{entry.status}</td><td className="right">{<DisplayAmount amount={entry.total_debit} sourceCurrency={currency} />}</td><td className="right">{<DisplayAmount amount={entry.total_credit} sourceCurrency={currency} />}</td></tr>)}</tbody></table></div>}<AccountingPagination params={params} pageKey="journal_page" page={page} count={count} pageSize={pageSize}/></section>;
}

async function AccountingWorkspace({ searchParams }: { searchParams: Promise<AccountingSearchParams> }) {
  const params = await searchParams;
  const ledgerPage = safePage(params.ledger_page);
  const ledgerAccount = (params.ledger_account ?? "").trim().slice(0, 100);
  const ctx = await requireOrganization();
  await requirePermission(ctx, "accounting.view");
  const { data: organization, error: organizationError } = await ctx.supabase.from("organizations").select("currency").eq("id", ctx.organizationId).single();
  if (organizationError) throw new Error("Impossible de charger la devise de l’organisation : " + organizationError.message);
  const currency = organization?.currency || "MGA";
  const requestedReversal = String(params.reversal_id || "");
  const reversalId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedReversal) ? requestedReversal : null;
  let reversalPreview: { entry: any; lines: any[] } | null = null;
  if (reversalId) {
    const [{ data: entry, error: entryError }, { data: lines, error: linesError }] = await Promise.all([
      ctx.supabase.from("journal_entries").select("id,entry_date,reference,status,total_debit,total_credit,description").eq("organization_id", ctx.organizationId).eq("id", reversalId).maybeSingle(),
      ctx.supabase.from("journal_entry_lines").select("id,account_key,account_label,debit,credit").eq("organization_id", ctx.organizationId).eq("journal_entry_id", reversalId).order("id"),
    ]);
    if (entryError || linesError) throw new Error("Prévisualisation impossible : " + (entryError?.message || linesError?.message));
    if (entry && lines) reversalPreview = { entry, lines };
  }
  return <>
    <div className="pageHead"><div><h1>Comptabilité</h1><p>Journal, balance, grand livre et contrôles indépendants — PCG 2005 de Madagascar.</p></div></div>
    <Suspense fallback={<CriticalPanelSkeleton title="Balance PCG et contrôle de partie double" />}><AccountingTrialBalancePanel ctx={ctx}/></Suspense>
    <Suspense fallback={<CriticalPanelSkeleton title="Contrôles d’intégrité du journal" />}><AccountingIntegrityPanel ctx={ctx} params={params}/></Suspense>
    <Suspense fallback={<CriticalPanelSkeleton title="Rapprochements financiers" />}><AccountingReconciliationPanel ctx={ctx} currency={currency}/></Suspense>
    <section className="card section"><h2>Prévisualisation de contrepassation — sans enregistrement</h2><p className="muted">L’aperçu inverse les débits et crédits sans modifier la pièce originale, son statut ou les règlements.</p>
      {reversalPreview ? <><p>Pièce d’origine : <strong>{reversalPreview.entry.reference}</strong> — {reversalPreview.entry.entry_date} — {reversalPreview.entry.status}</p><div className="tableWrap"><table><thead><tr><th>Compte</th><th>Libellé</th><th className="right">Débit correctif</th><th className="right">Crédit correctif</th></tr></thead><tbody>{reversalPreview.lines.map((line: any) => <tr key={line.id}><td>{line.account_key}</td><td>{line.account_label}</td><td className="right">{<DisplayAmount amount={line.credit} sourceCurrency={currency} />}</td><td className="right">{<DisplayAmount amount={line.debit} sourceCurrency={currency} />}</td></tr>)}</tbody></table></div><p><strong>Totaux inversés : débit {<DisplayAmount amount={reversalPreview.lines.reduce((sum: number, line: any) => sum + Number(line.credit || 0), 0)} sourceCurrency={currency} />} ; crédit {<DisplayAmount amount={reversalPreview.lines.reduce((sum: number, line: any) => sum + Number(line.debit || 0), 0)} sourceCurrency={currency} />}</strong>.</p><p className="muted">L’exécution reste désactivée tant que les clôtures, autorisations et procédures de restauration ne sont pas vérifiées.</p></> : <p>Sélectionne une pièce du journal pour prévisualiser sa contrepassation.</p>}
    </section>
    <Suspense fallback={<CriticalPanelSkeleton title="Grand livre détaillé" />}><AccountingLedgerPanel ctx={ctx} ledgerPage={ledgerPage} ledgerAccount={ledgerAccount} pageSize={100} currency={currency}/></Suspense>
    <Suspense fallback={<CriticalPanelSkeleton title="Journal comptable" />}><AccountingJournalPanel ctx={ctx} currency={currency} params={params}/></Suspense>
  </>;
}

export default function AccountingPage(props: any) {
  return <ProgressiveModuleBoundary title="Comptabilité" description="Le journal, la balance, les rapprochements et les contrôles d’intégrité se chargent indépendamment."><AccountingWorkspace {...props}/></ProgressiveModuleBoundary>;
}
