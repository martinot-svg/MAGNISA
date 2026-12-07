"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { parseBankStatementCsv, type ParsedBankStatementLine } from "@/lib/treasury/bank-statement-csv";
import { parseBankStatementXlsx } from "@/lib/treasury/bank-statement-xlsx";
import { parseBankStatementDocument } from "@/lib/treasury/bank-statement-document";
import { rankBankStatementCandidates } from "@/lib/treasury/bank-statement-matching";
import treasuryStyles from "@/app/(app)/tresorerie/treasury-responsive.module.css";

type Account = { id: string; name: string; type: string; details?: Record<string, unknown> | null };
type Statement = {
  id: string; financial_account_id: string; statement_reference: string;
  period_start: string; period_end: string; currency: string;
  opening_balance: number; closing_balance: number; status: string; imported_at: string;
};
type StatementLine = {
  id: string; statement_id: string; line_number: number; transaction_date: string; value_date: string | null;
  description: string; reference: string | null; amount: number; running_balance: number | null;
  external_id: string | null; match_status: "unmatched" | "matched" | "ignored";
  matched_transaction_id: string | null; raw_data?: Record<string, unknown> | null;
};
type Transaction = { id: string; financial_account_id: string; transaction_date: string; amount: number; description?: string | null; reference?: string | null; magnisa_reference?: string | null };

export function TreasuryBankStatementImport({
  accounts, statements, canImport, importStatement, loadStatementDetails, matchLine, ignoreLine, finalizeStatement,
}: {
  accounts: Account[];
  statements: Statement[];
  loadStatementDetails: (statementId: string) => Promise<{ lines: StatementLine[]; transactions: Transaction[] }>;
  canImport: boolean;
  importStatement: (formData: FormData) => Promise<void>;
  matchLine: (formData: FormData) => Promise<void>;
  ignoreLine: (formData: FormData) => Promise<void>;
  finalizeStatement: (formData: FormData) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [documentExtraction, setDocumentExtraction] = useState<"pdf-text" | "ocr" | null>(null);
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [documentReviewed, setDocumentReviewed] = useState(false);
  const [previewCount, setPreviewCount] = useState(0);
  const [sourcePreviewLines, setSourcePreviewLines] = useState<ParsedBankStatementLine[]>([]);
  const [previewLines, setPreviewLines] = useState<ParsedBankStatementLine[]>([]);
  const [previewPage, setPreviewPage] = useState(0);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [parseError, setParseError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedStatementId, setSelectedStatementId] = useState("");
  const [statementLines, setStatementLines] = useState<StatementLine[]>([]);
  const [candidateTransactions, setCandidateTransactions] = useState<Transaction[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [pending, startTransition] = useTransition();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const currency = String(selectedAccount?.details?.currency ?? "MGA").toUpperCase();
  const canSubmitImport = Boolean(file && accountId && !parseError && previewLines.length > 0);
  const previewPageSize = 25;
  const previewPageCount = Math.max(1, Math.ceil(previewLines.length / previewPageSize));
  const visiblePreviewLines = previewLines.slice(previewPage * previewPageSize, (previewPage + 1) * previewPageSize);
  const previewTotals = useMemo(() => previewLines.reduce((totals, line) => {
    totals.credits += Math.max(line.amount, 0);
    totals.debits += Math.max(-line.amount, 0);
    totals.net += line.amount;
    return totals;
  }, { credits: 0, debits: 0, net: 0 }), [previewLines]);

  const statementRows = useMemo(() => statements.slice(0, 20), [statements]);


  useEffect(() => {
    let cancelled = false;
    if (!selectedStatementId) {
      setStatementLines([]);
      setCandidateTransactions([]);
      setDetailsError("");
      return;
    }
    setDetailsLoading(true);
    setDetailsError("");
    setStatementLines([]);
    setCandidateTransactions([]);
    loadStatementDetails(selectedStatementId)
      .then((result) => {
        if (cancelled) return;
        setStatementLines(result.lines);
        setCandidateTransactions(result.transactions);
      })
      .catch((error) => {
        if (cancelled) return;
        setDetailsError(error instanceof Error ? error.message : "Impossible de charger le détail du relevé.");
      })
      .finally(() => {
        if (!cancelled) setDetailsLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedStatementId, loadStatementDetails]);

  async function selectFile(next: File | null) {
    setFile(next); setPreviewCount(0); setSourcePreviewLines([]); setPreviewLines([]); setPreviewPage(0); setParseError(""); setMessage(""); setOcrConfidence(null); setDocumentReviewed(false);
    if (!next) return;
    const extension = next.name.toLowerCase();
    const isCsv = extension.endsWith(".csv");
    const isXlsx = extension.endsWith(".xlsx");
    const isDocument = /\.(pdf|png|jpe?g)$/.test(extension);
    setDocumentExtraction(null);
    if ((!isCsv && !isXlsx && !isDocument) || next.size < 1 || next.size > 10 * 1024 * 1024) {
      setParseError("Choisis un CSV, XLSX, PDF, PNG ou JPEG de 10 Mo maximum."); return;
    }
    try {
      const bytes = new Uint8Array(await next.arrayBuffer());
      let lines: ParsedBankStatementLine[];
      if (isDocument) {
        const result = await parseBankStatementDocument(next);
        lines = result.lines;
        setDocumentExtraction(result.extraction);
        setOcrConfidence(result.confidence);
      } else if (isXlsx) {
        lines = parseBankStatementXlsx(bytes).lines;
      } else {
        const csvText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (csvText.includes("\u0000")) throw new Error("Le fichier contient des caractères binaires incompatibles avec un CSV.");
        lines = parseBankStatementCsv(csvText).lines;
      }
      setSourcePreviewLines(lines);
      setPreviewLines(lines);
      setPreviewCount(lines.length);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "Impossible de lire ce fichier CSV.");
    }
  }

  function submit(formData: FormData) {
    if (!canSubmitImport) return;
    if (documentExtraction && !documentReviewed) { setParseError("Confirme la vérification humaine de toutes les lignes extraites avant l’enregistrement."); return; }
    if (file) formData.set("statement_file", file);
    if (documentExtraction) {
      // The server re-extracts the original uploaded bytes; only the review
      // attestation and explicit human corrections cross this boundary.
      formData.set("document_review_confirmed", "true");
    }
    const sourceByLine = new Map(sourcePreviewLines.map((line) => [line.line_number, line]));
    const editableFields = ["transaction_date", "value_date", "description", "reference", "amount", "running_balance", "external_id"] as const;
    const corrections = previewLines.flatMap((line) => {
      const source = sourceByLine.get(line.line_number);
      if (!source) return [];
      const patch: Record<string, unknown> = { line_number: line.line_number };
      for (const field of editableFields) {
        if (source[field] !== line[field]) patch[field] = line[field];
      }
      return Object.keys(patch).length > 1 ? [patch] : [];
    });
    formData.set("corrected_lines", JSON.stringify(corrections));
    setMessage(""); setParseError("");
    startTransition(async () => {
      try {
        await importStatement(formData);
        setMessage("Relevé importé. Les mouvements sont enregistrés pour rapprochement, sans créer de mouvements de trésorerie.");
        setFile(null); setDocumentExtraction(null); setOcrConfidence(null); setDocumentReviewed(false); setPreviewCount(0); setSourcePreviewLines([]); setPreviewLines([]); setPreviewPage(0); setFileInputKey((value) => value + 1);
      } catch (error) {
        setParseError(error instanceof Error ? error.message : "L'import a échoué.");
      }
    });
  }

  function updatePreviewLine(
    lineNumber: number,
    field: "transaction_date" | "value_date" | "description" | "reference" | "amount" | "running_balance" | "external_id",
    rawValue: string,
  ) {
    setPreviewLines((current) => current.map((line) => {
      if (line.line_number !== lineNumber) return line;
      let value: unknown = rawValue;
      if (field === "amount" || field === "running_balance") {
        value = rawValue.trim() === "" && field === "running_balance" ? null : Number(rawValue);
      } else if (field === "value_date" || field === "reference" || field === "external_id") {
        value = rawValue.trim() === "" ? null : rawValue;
      }
      return { ...line, [field]: value } as ParsedBankStatementLine;
    }));
  }

  return (
    <div className="section">
      {canImport ? <div className="card">
        <h3>Importer un relevé bancaire</h3>
        <p className="muted">Le fichier est conservé dans un espace privé. L'import ne crée aucun encaissement ni décaissement ; il prépare uniquement le rapprochement.</p>
        <form action={submit} className="form">
          <label>Compte bancaire ou Mobile Money
            <select name="account_id" value={accountId} onChange={(event) => setAccountId(event.target.value)} required>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {String(account.details?.currency ?? "MGA").toUpperCase()}</option>)}
            </select>
          </label>
          <div className="grid2">
            <label>Référence du relevé<input name="reference" required maxLength={120} placeholder="Ex. RELEVE-2026-11" /></label>
            <label>Devise<input name="currency" value={currency} readOnly /></label>
            <label>Date de début<input name="period_start" type="date" required /></label>
            <label>Date de fin<input name="period_end" type="date" required /></label>
            <label>Solde d'ouverture<input name="opening_balance" type="number" step="0.01" required /></label>
            <label>Solde de clôture<input name="closing_balance" type="number" step="0.01" required /></label>
          </div>
          <label>Fichier de relevé (CSV, XLSX, PDF ou image)<input key={fileInputKey} type="file" accept=".csv,.xlsx,.pdf,.png,.jpg,.jpeg,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/pdf,image/png,image/jpeg" capture="environment" onChange={(event) => void selectFile(event.target.files?.[0] ?? null)} required /></label>
          <p className="muted">CSV/XLSX : colonnes bancaires habituelles. PDF texte : extraction des opérations. PDF numérisé, PNG et JPEG : OCR local en français et anglais. Les résultats restent à vérifier et corriger avant enregistrement.</p>
          {documentExtraction && <><p className="muted" role="status">{documentExtraction === "ocr" ? "OCR local terminé." : "Texte du PDF extrait."} {ocrConfidence !== null && <>Confiance moyenne OCR : {Math.round(ocrConfidence)} %.</>} Vérifie attentivement les montants et les dates sur le document original.</p><label><input type="checkbox" checked={documentReviewed} onChange={(event) => setDocumentReviewed(event.target.checked)} /> Je confirme avoir vérifié les dates, libellés, montants et soldes extraits.</label></>}
          {previewLines.length > 0 && <div className="section" aria-label="Vérification et correction des lignes du relevé">
            <div className="card">
              <h3>Vérifier et corriger avant l'enregistrement</h3>
              <p className="muted">Les valeurs extraites sont modifiables. Le fichier source original reste conservé comme preuve ; les corrections sont enregistrées séparément dans les données de traçabilité de chaque ligne.</p>
              <p className="muted" role="status">{previewCount.toLocaleString("fr-FR")} ligne(s) · Crédits : {previewTotals.credits.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency} · Débits : {previewTotals.debits.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency} · Net : {previewTotals.net.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</p>
              <div className="muted">Corrige les dates, libellés, références, montants et soldes courants. Les contrôles serveur recalculeront les soldes avant tout enregistrement.</div>
            </div>
            <div className={`card ${treasuryStyles.tableWrap}`}>
              <table className={treasuryStyles.table}>
                <thead><tr><th>Ligne / source</th><th>Date opération</th><th>Date valeur</th><th>Libellé</th><th>Référence</th><th>Montant ({currency})</th><th>Solde courant</th><th>Identifiant bancaire</th></tr></thead>
                <tbody>{visiblePreviewLines.map((line) => <tr key={line.line_number}>
                  <td data-label="Ligne / source"><strong>#{line.line_number}</strong><details><summary>Voir la ligne source</summary><pre style={{ whiteSpace: "pre-wrap", maxWidth: "260px" }}>{JSON.stringify(line.raw_data, null, 2)}</pre></details></td>
                  <td data-label="Date opération"><input aria-label={`Date opération ligne ${line.line_number}`} type="date" value={line.transaction_date} onChange={(event) => updatePreviewLine(line.line_number, "transaction_date", event.target.value)} /></td>
                  <td data-label="Date valeur"><input aria-label={`Date valeur ligne ${line.line_number}`} type="date" value={line.value_date ?? ""} onChange={(event) => updatePreviewLine(line.line_number, "value_date", event.target.value)} /></td>
                  <td data-label="Libellé"><input aria-label={`Libellé ligne ${line.line_number}`} value={line.description} maxLength={2000} onChange={(event) => updatePreviewLine(line.line_number, "description", event.target.value)} /></td>
                  <td data-label="Référence"><input aria-label={`Référence ligne ${line.line_number}`} value={line.reference ?? ""} maxLength={500} onChange={(event) => updatePreviewLine(line.line_number, "reference", event.target.value)} /></td>
                  <td data-label="Montant"><input aria-label={`Montant ligne ${line.line_number}`} type="number" step="0.01" value={Number.isFinite(line.amount) ? line.amount : ""} onChange={(event) => updatePreviewLine(line.line_number, "amount", event.target.value)} /></td>
                  <td data-label="Solde courant"><input aria-label={`Solde courant ligne ${line.line_number}`} type="number" step="0.01" value={line.running_balance ?? ""} onChange={(event) => updatePreviewLine(line.line_number, "running_balance", event.target.value)} /></td>
                  <td data-label="Identifiant bancaire"><input aria-label={`Identifiant bancaire ligne ${line.line_number}`} value={line.external_id ?? ""} maxLength={255} onChange={(event) => updatePreviewLine(line.line_number, "external_id", event.target.value)} /></td>
                </tr>)}</tbody>
              </table>
            </div>
            <div className="row" style={{ alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
              <span className="muted">Lignes {previewPage * previewPageSize + 1} à {Math.min((previewPage + 1) * previewPageSize, previewLines.length)} sur {previewLines.length}</span>
              <div className="row" style={{ gap: "8px" }}>
                <button className="button secondary" type="button" disabled={previewPage === 0} onClick={() => setPreviewPage((page) => Math.max(0, page - 1))}>Précédent</button>
                <span className="muted">Page {previewPage + 1}/{previewPageCount}</span>
                <button className="button secondary" type="button" disabled={previewPage + 1 >= previewPageCount} onClick={() => setPreviewPage((page) => Math.min(previewPageCount - 1, page + 1))}>Suivant</button>
              </div>
            </div>
          </div>}
          {parseError && <p className="error" role="alert">{parseError}</p>}
          {message && <p role="status">{message}</p>}
          <button className="button" type="submit" disabled={!canSubmitImport || pending || Boolean(documentExtraction && !documentReviewed)}>{pending ? "Import en cours…" : "Importer le relevé"}</button>
        </form>
      </div> : <p className="muted">Votre rôle permet de consulter les relevés, mais pas de les importer ou rapprocher.</p>}
      <div className="section">
        <h3>Relevés importés</h3>
        {!statementRows.length ? <p className="muted">Aucun relevé bancaire importé.</p> :
          <div className={`card ${treasuryStyles.tableWrap}`}>
            <table className={treasuryStyles.table}>
              <thead><tr><th>Référence</th><th>Compte</th><th>Période</th><th>Clôture</th><th>État</th></tr></thead>
              <tbody>{statementRows.map((statement) => <tr key={statement.id}>
                <td data-label="Référence">{statement.statement_reference}</td>
                <td data-label="Compte">{accounts.find((account) => account.id === statement.financial_account_id)?.name ?? "Compte"}</td>
                <td data-label="Période">{statement.period_start} – {statement.period_end}</td>
                <td data-label="Clôture">{Number(statement.closing_balance).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} {statement.currency}</td>
                <td data-label="État">{statement.status === "reconciled" ? "Rapproché" : statement.status === "reconciling" ? "En cours" : "Importé"}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        {statementRows.length > 0 && <div className="form">
          <label>Consulter le détail d’un relevé
            <select value={selectedStatementId} onChange={(event) => setSelectedStatementId(event.target.value)}>
              <option value="">Sélectionner un relevé…</option>
              {statementRows.map((statement) => <option key={statement.id} value={statement.id}>{statement.statement_reference} · {statement.period_start} – {statement.period_end}</option>)}
            </select>
          </label>
        </div>}
        {selectedStatementId && (() => {
          const statement = statementRows.find((item) => item.id === selectedStatementId);
          if (!statement) return null;
          const unresolved = statementLines.filter((line) => line.match_status === "unmatched").length;
          const locked = statement.status === "reconciled" || statement.status === "cancelled";
          const accountName = accounts.find((account) => account.id === statement.financial_account_id)?.name ?? "Compte";
          return <div className="section">
            <div className="card">
              <h3>{statement.statement_reference} · {accountName}</h3>
              <p className="muted">Solde initial : {Number(statement.opening_balance).toLocaleString("fr-FR",{minimumFractionDigits:2})} {statement.currency} · Solde final : {Number(statement.closing_balance).toLocaleString("fr-FR",{minimumFractionDigits:2})} {statement.currency}</p>
              <p className="muted">{statementLines.length} ligne(s) · {statementLines.filter((line)=>line.match_status==="matched").length} rapprochée(s) · {statementLines.filter((line)=>line.match_status==="ignored").length} ignorée(s) · {unresolved} en attente</p>
              {canImport && !locked && <form action={finalizeStatement}>
                <input type="hidden" name="statement_id" value={statement.id}/>
                <button className="button" type="submit" disabled={unresolved>0 || statementLines.length===0}>Finaliser le rapprochement</button>
              </form>}
            </div>
            {detailsLoading ? <p className="muted" role="status">Chargement sécurisé des lignes et mouvements de cette période…</p> :
              detailsError ? <p className="error" role="alert">{detailsError}</p> :
              !statementLines.length ? <p className="muted">Aucune ligne disponible pour ce relevé.</p> :
              <div className={`card ${treasuryStyles.tableWrap}`}>
                <table className={treasuryStyles.table}>
                  <thead><tr><th>Ligne / date</th><th>Libellé / référence</th><th>Montant</th><th>État</th><th>Action</th></tr></thead>
                  <tbody>{statementLines.map((line) => {
                    const candidates = rankBankStatementCandidates(line, candidateTransactions, statement.financial_account_id);
                    return <tr key={line.id}>
                      <td data-label="Ligne / date">#{line.line_number}<div className="muted">{line.transaction_date}</div>{line.value_date && <div className="muted">Valeur : {line.value_date}</div>}</td>
                      <td data-label="Libellé / référence">{line.description || "—"}<div className="muted">{line.reference || line.external_id || "Sans référence"}</div></td>
                      <td data-label="Montant">{Number(line.amount).toLocaleString("fr-FR",{minimumFractionDigits:2})} {statement.currency}</td>
                      <td data-label="État">{line.match_status==="matched" ? <><strong>Rapprochée</strong><div className="muted">{line.matched_transaction_id?.slice(0,8)}</div></> : line.match_status==="ignored" ? <><strong>Ignorée</strong><div className="muted">{String(line.raw_data?.ignore_reason || "Justification enregistrée")}</div></> : "À traiter"}</td>
                      <td data-label="Action">{canImport && !locked && line.match_status==="unmatched" ? <div className="form">
                        {candidates.length ? <form action={matchLine}>
                          <input type="hidden" name="line_id" value={line.id}/>
                          <label>Mouvement existant
                            <select name="transaction_id" required>
                              {candidates.map((candidate)=><option key={candidate.id} value={candidate.id}>{candidate.transaction_date} · {candidate.description || candidate.reference || candidate.magnisa_reference || candidate.id.slice(0,8)} · {Number(candidate.amount).toLocaleString("fr-FR",{minimumFractionDigits:2})} · {candidate.score}/100</option>)}
                            </select>
                          </label>
                          <p className="muted">Suggestions classées par référence et libellé ; compte, date et montant doivent rester strictement identiques. La sélection et la validation restent manuelles.</p><button className="button" type="submit">Confirmer ce rapprochement</button>
                        </form> : <p className="muted">Aucun mouvement exact trouvé pour ce compte, cette date et ce montant. Vérifie les données avant toute décision.</p>}
                        <details><summary>Ignorer avec justification</summary>
                          <form action={ignoreLine} className="form">
                            <input type="hidden" name="line_id" value={line.id}/>
                            <label>Motif (8 caractères minimum)<input name="reason" minLength={8} maxLength={500} required placeholder="Ex. frais déjà comptabilisés"/></label>
                            <button className="button" type="submit">Enregistrer l’ignorance</button>
                          </form>
                        </details>
                      </div> : line.match_status==="unmatched" ? <span className="muted">Action réservée à un rôle habilité.</span> : "—"}</td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>}
          </div>;
        })()}
      </div>
    </div>
  );
}
