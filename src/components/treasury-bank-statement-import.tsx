"use client";

import { useMemo, useState, useTransition } from "react";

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

function parseCsv(source: string): { headers: string[]; rows: string[][] } {
  const text = source.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiters = [",", ";", "\t"];
  const delimiter = delimiters.sort((a, b) =>
    firstLine.split(b).length - firstLine.split(a).length
  )[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === delimiter && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  if (rows.length < 2) throw new Error("Le fichier doit contenir un en-tête et au moins une opération.");
  return { headers: rows[0].map((h) => h.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_")), rows: rows.slice(1) };
}

function parseDate(value: string): string {
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const match = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  throw new Error(`Date non reconnue : ${value}`);
}
function parseAmount(value: string): number {
  const normalized = value.replace(/[\s\u00a0]/g, "").replace(/[€$£]/g, "");
  const parsed = normalized.includes(",") && !normalized.includes(".")
    ? Number(normalized.replace(",", "."))
    : Number(normalized.replace(/,(?=\d{3}(?:\D|$))/g, ""));
  if (!Number.isFinite(parsed) || Math.round(parsed * 100) !== parsed * 100) throw new Error(`Montant invalide : ${value}`);
  return parsed;
}

export function TreasuryBankStatementImport({
  accounts, statements, lines, transactions, canImport, importStatement, matchLine, ignoreLine, finalizeStatement,
}: {
  accounts: Account[];
  statements: Statement[];
  lines: StatementLine[];
  transactions: Transaction[];
  canImport: boolean;
  importStatement: (formData: FormData) => Promise<void>;
  matchLine: (formData: FormData) => Promise<void>;
  ignoreLine: (formData: FormData) => Promise<void>;
  finalizeStatement: (formData: FormData) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [linesJson, setLinesJson] = useState("");
  const [previewCount, setPreviewCount] = useState(0);
  const [parseError, setParseError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedStatementId, setSelectedStatementId] = useState("");
  const [pending, startTransition] = useTransition();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const currency = String(selectedAccount?.details?.currency ?? "MGA").toUpperCase();
  const canSubmitImport = Boolean(file && linesJson && accountId && !parseError && previewCount > 0);

  const statementRows = useMemo(() => statements.slice(0, 20), [statements]);

  async function selectFile(next: File | null) {
    setFile(next); setLinesJson(""); setPreviewCount(0); setParseError(""); setMessage("");
    if (!next) return;
    if (!next.name.toLowerCase().endsWith(".csv") || next.size > 10 * 1024 * 1024) {
      setParseError("Choisis un fichier CSV de 10 Mo maximum."); return;
    }
    try {
      const parsed = parseCsv(await next.text());
      const aliases: Record<string, string[]> = {
        date: ["date", "transaction_date", "date_operation"],
        amount: ["amount", "montant", "debit_credit", "montant_operation"],
        description: ["description", "libelle", "label", "motif"],
        reference: ["reference", "ref", "reference_operation"],
        external_id: ["external_id", "bank_id", "id_operation", "identifiant"],
        value_date: ["value_date", "date_valeur"],
        running_balance: ["running_balance", "balance", "solde"],
      };
      const indexes: Record<string, number> = {};
      for (const [field, candidates] of Object.entries(aliases)) {
        indexes[field] = parsed.headers.findIndex((header) => candidates.includes(header));
      }
      if (indexes.date < 0 || indexes.amount < 0) {
        throw new Error("Colonnes obligatoires introuvables : date et amount/montant.");
      }
      if (parsed.rows.length > 5000) throw new Error("Le relevé dépasse la limite de 5 000 lignes.");
      const lines = parsed.rows.map((row, index) => {
        const get = (field: string) => indexes[field] >= 0 ? (row[indexes[field]] ?? "") : "";
        return {
          line_number: index + 1,
          transaction_date: parseDate(get("date")),
          value_date: get("value_date") ? parseDate(get("value_date")) : null,
          description: get("description"),
          reference: get("reference") || null,
          amount: parseAmount(get("amount")),
          running_balance: get("running_balance") ? parseAmount(get("running_balance")) : null,
          external_id: get("external_id") || null,
          raw_data: Object.fromEntries(parsed.headers.map((header, i) => [header || `column_${i + 1}`, row[i] ?? ""])),
        };
      });
      if (lines.some((line) => line.amount === 0)) throw new Error("Un montant de mouvement ne peut pas être nul.");
      setLinesJson(JSON.stringify(lines)); setPreviewCount(lines.length);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "Impossible de lire ce fichier CSV.");
    }
  }

  function submit(formData: FormData) {
    if (!canSubmitImport) return;
    formData.set("lines_json", linesJson);
    if (file) formData.set("statement_file", file);
    setMessage(""); setParseError("");
    startTransition(async () => {
      try {
        await importStatement(formData);
        setMessage("Relevé importé. Les mouvements sont enregistrés pour rapprochement, sans créer de mouvements de trésorerie.");
        setFile(null); setLinesJson(""); setPreviewCount(0);
      } catch (error) {
        setParseError(error instanceof Error ? error.message : "L'import a échoué.");
      }
    });
  }

  return (
    <div className="section">
      {canImport ? <div className="card">
        <h3>Importer un relevé bancaire CSV</h3>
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
          <label>Fichier CSV<input type="file" accept=".csv,text/csv" onChange={(event) => void selectFile(event.target.files?.[0] ?? null)} required /></label>
          <p className="muted">Colonnes requises : date, amount (ou montant). Colonnes facultatives : description, reference, external_id, value_date, running_balance. Dates acceptées : AAAA-MM-JJ ou JJ/MM/AAAA.</p>
          {previewCount > 0 && <p role="status">{previewCount.toLocaleString("fr-FR")} ligne(s) lue(s) et prêtes à être contrôlées par le serveur.</p>}
          {parseError && <p className="error" role="alert">{parseError}</p>}
          {message && <p role="status">{message}</p>}
          <button className="button" type="submit" disabled={!canSubmitImport || pending}>{pending ? "Import en cours…" : "Importer le relevé"}</button>
        </form>
      </div> : <p className="muted">Votre rôle permet de consulter les relevés, mais pas de les importer ou rapprocher.</p>}
      <div className="section">
        <h3>Relevés importés</h3>
        {!statementRows.length ? <p className="muted">Aucun relevé bancaire importé.</p> :
          <div className="card" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%" }}>
              <thead><tr><th>Référence</th><th>Compte</th><th>Période</th><th>Clôture</th><th>État</th></tr></thead>
              <tbody>{statementRows.map((statement) => <tr key={statement.id}>
                <td>{statement.statement_reference}</td>
                <td>{accounts.find((account) => account.id === statement.financial_account_id)?.name ?? "Compte"}</td>
                <td>{statement.period_start} – {statement.period_end}</td>
                <td>{Number(statement.closing_balance).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} {statement.currency}</td>
                <td>{statement.status === "reconciled" ? "Rapproché" : statement.status === "reconciling" ? "En cours" : "Importé"}</td>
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
          const statementLines = lines.filter((line) => line.statement_id === statement.id).sort((a,b) => a.line_number-b.line_number);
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
            {!statementLines.length ? <p className="muted">Aucune ligne disponible pour ce relevé.</p> :
              <div className="card" style={{overflowX:"auto"}}>
                <table style={{width:"100%"}}>
                  <thead><tr><th>Ligne / date</th><th>Libellé / référence</th><th>Montant</th><th>État</th><th>Action</th></tr></thead>
                  <tbody>{statementLines.map((line) => {
                    const candidates = transactions.filter((transaction) =>
                      transaction.financial_account_id === statement.financial_account_id &&
                      Number(transaction.amount) === Number(line.amount) &&
                      transaction.transaction_date === line.transaction_date
                    );
                    return <tr key={line.id}>
                      <td>#{line.line_number}<div className="muted">{line.transaction_date}</div>{line.value_date && <div className="muted">Valeur : {line.value_date}</div>}</td>
                      <td>{line.description || "—"}<div className="muted">{line.reference || line.external_id || "Sans référence"}</div></td>
                      <td>{Number(line.amount).toLocaleString("fr-FR",{minimumFractionDigits:2})} {statement.currency}</td>
                      <td>{line.match_status==="matched" ? <><strong>Rapprochée</strong><div className="muted">{line.matched_transaction_id?.slice(0,8)}</div></> : line.match_status==="ignored" ? <><strong>Ignorée</strong><div className="muted">{String(line.raw_data?.ignore_reason || "Justification enregistrée")}</div></> : "À traiter"}</td>
                      <td>{canImport && !locked && line.match_status==="unmatched" ? <div className="form">
                        {candidates.length ? <form action={matchLine}>
                          <input type="hidden" name="line_id" value={line.id}/>
                          <label>Mouvement existant
                            <select name="transaction_id" required>
                              {candidates.map((candidate)=><option key={candidate.id} value={candidate.id}>{candidate.transaction_date} · {candidate.description || candidate.reference || candidate.magnisa_reference || candidate.id.slice(0,8)} · {Number(candidate.amount).toLocaleString("fr-FR",{minimumFractionDigits:2})}</option>)}
                            </select>
                          </label>
                          <button className="button" type="submit">Rapprocher</button>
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
