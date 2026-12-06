export type ParsedBankStatementLine = {
  line_number: number;
  transaction_date: string;
  value_date: string | null;
  description: string;
  reference: string | null;
  amount: number;
  running_balance: number | null;
  external_id: string | null;
  raw_data: Record<string, unknown>;
};
export type ParsedBankStatementCsv = { headers: string[]; lines: ParsedBankStatementLine[] };

const aliases: Record<string, string[]> = {
  date: ["date", "transaction_date", "date_operation"],
  amount: ["amount", "montant", "debit_credit", "montant_operation"],
  debit: ["debit", "debit_amount", "debit_montant", "montant_debit"],
  credit: ["credit", "credit_amount", "credit_montant", "montant_credit"],
  description: ["description", "libelle", "label", "motif"],
  reference: ["reference", "ref", "reference_operation"],
  external_id: ["external_id", "bank_id", "id_operation", "identifiant"],
  value_date: ["value_date", "date_valeur"],
  running_balance: ["running_balance", "balance", "solde"],
};
function normalizeHeader(value: string): string {
  return value.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_");
}
function parseCsvRows(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  const delimiters = [",", ";", "\t"];
  const counts = new Map(delimiters.map((delimiter) => [delimiter, 0]));
  let inHeaderQuote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && inHeaderQuote && text[i + 1] === '"') { i++; continue; }
    if (char === '"') inHeaderQuote = !inHeaderQuote;
    else if (!inHeaderQuote && (char === "\n" || char === "\r")) break;
    else if (!inHeaderQuote && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  const delimiter = delimiters.reduce((best, candidate) =>
    (counts.get(candidate) ?? 0) > (counts.get(best) ?? 0) ? candidate : best, ",");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closedQuote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (char === '"') {
      if (quoted) {
        quoted = false;
        closedQuote = true;
      } else if (cell.trim() === "") {
        cell = "";
        quoted = true;
      } else {
        throw new Error("Guillemet inattendu dans un champ CSV.");
      }
    } else if (closedQuote && char !== delimiter && char !== "\n" && char !== "\r" && !/\s/.test(char)) {
      throw new Error("Caractère inattendu après un champ CSV entre guillemets.");
    } else if (closedQuote && /\s/.test(char) && char !== "\n" && char !== "\r") {
      // Allow harmless spaces between the closing quote and delimiter.
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim()); cell = ""; closedQuote = false;
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = ""; closedQuote = false;
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("Le CSV contient un guillemet non fermé.");
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}
export function parseBankStatementDate(value: string): string {
  const v = value.trim();
  let year: number, month: number, day: number;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    [year, month, day] = v.split("-").map(Number);
  } else {
    const match = v.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
    if (!match) throw new Error("Date non reconnue : " + value);
    day = Number(match[1]); month = Number(match[2]); year = Number(match[3]);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error("Date de calendrier invalide : " + value);
  }
  return year.toString().padStart(4, "0") + "-" + month.toString().padStart(2, "0") + "-" + day.toString().padStart(2, "0");
}
export function parseBankStatementAmount(value: string): number {
  let input = value.trim().replace(/[\s\u00a0]/g, "").replace(/[€$£]/g, "");
  let negative = false;
  const accountingNegative = input.startsWith("(") && input.endsWith(")");
  if (accountingNegative) {
    negative = true;
    input = input.slice(1, -1);
  } else if (input.startsWith("(") || input.endsWith(")")) {
    throw new Error("Parenthèses de montant invalides : " + value);
  }
  if (input.startsWith("-") || input.startsWith("+")) {
    if (accountingNegative) throw new Error("Signe redondant dans le montant : " + value);
    if (input[0] === "-") negative = !negative;
    input = input.slice(1);
  }
  if (!input || !/^[0-9.,]+$/.test(input)) throw new Error("Montant invalide : " + value);

  const commaCount = (input.match(/,/g) ?? []).length;
  const dotCount = (input.match(/\./g) ?? []).length;
  let canonical = input;
  if (commaCount && dotCount) {
    const decimal = input.lastIndexOf(",") > input.lastIndexOf(".") ? "," : ".";
    const grouping = decimal === "," ? "." : ",";
    const parts = input.split(decimal);
    if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[1])) throw new Error("Précision monétaire invalide : " + value);
    const groups = parts[0].split(grouping);
    if (groups.length > 1 && (!/^\d{1,3}$/.test(groups[0]) || groups.slice(1).some((part) => !/^\d{3}$/.test(part)))) {
      throw new Error("Groupement des milliers invalide : " + value);
    }
    if (!groups.every((part) => /^\d+$/.test(part))) throw new Error("Montant invalide : " + value);
    canonical = groups.join("") + "." + parts[1];
  } else if (commaCount || dotCount) {
    const separator = commaCount ? "," : ".";
    const count = commaCount || dotCount;
    if (count > 1) {
      const groupingPattern = separator === ","
        ? /^\d{1,3}(?:,\d{3})+$/
        : /^\d{1,3}(?:\.\d{3})+$/;
      if (!groupingPattern.test(input)) throw new Error("Format de montant ambigu : " + value);
      canonical = input.split(separator).join("");
    } else {
      const parts = input.split(separator);
      if (parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3 && parts[0] !== "0") {
        canonical = parts.join("");
      } else if (parts[1].length >= 1 && parts[1].length <= 2) {
        canonical = parts[0] + "." + parts[1];
      } else {
        throw new Error("Précision monétaire invalide ou ambiguë : " + value);
      }
    }
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(canonical)) throw new Error("Format de montant invalide : " + value);
  const amount = Number(canonical) * (negative ? -1 : 1);
  if (!Number.isFinite(amount) || Math.round(amount * 100) !== amount * 100) throw new Error("Montant invalide : " + value);
  return amount;
}
export function parseBankStatementCsv(source: string, period?: { start: string; end: string }): ParsedBankStatementCsv {
  const rows = parseCsvRows(source);
  if (rows.length < 2) throw new Error("Le fichier doit contenir un en-tête et au moins une opération.");
  if (rows.length > 5001) throw new Error("Le relevé dépasse la limite de 5 000 lignes.");
  const headers = rows[0].map(normalizeHeader);
  for (let index = 1; index < rows.length; index++) {
    if (rows[index].length !== headers.length) {
      throw new Error("Nombre de colonnes incohérent à la ligne " + (index + 1) + " du CSV.");
    }
  }
  const seen = new Set<string>();
  for (const header of headers) {
    if (!header) continue;
    if (seen.has(header)) throw new Error("Colonne dupliquée dans le CSV : " + header);
    seen.add(header);
  }
  const indexes: Record<string, number> = {};
  for (const [field, candidates] of Object.entries(aliases)) indexes[field] = headers.findIndex((header) => candidates.includes(header));
  if (indexes.date < 0 || (indexes.amount < 0 && indexes.debit < 0 && indexes.credit < 0)) throw new Error("Colonnes obligatoires introuvables : date et amount/montant, ou debit/credit.");
  for (const [field, candidates] of Object.entries(aliases)) {
    const matched = headers.filter((header) => candidates.includes(header));
    if (matched.length > 1) throw new Error("Plusieurs colonnes correspondent au champ " + field + " ; le relevé est ambigu.");
  }
  const lines = rows.slice(1).map((row, index) => {
    const get = (field: string) => indexes[field] >= 0 ? (row[indexes[field]] ?? "") : "";
    const transactionDate = parseBankStatementDate(get("date"));
    let amount: number;
    if (indexes.amount >= 0) {
      amount = parseBankStatementAmount(get("amount"));
    } else {
      const debit = get("debit") ? parseBankStatementAmount(get("debit")) : 0;
      const credit = get("credit") ? parseBankStatementAmount(get("credit")) : 0;
      if (debit < 0 || credit < 0 || (debit !== 0 && credit !== 0)) {
        throw new Error("Débit et crédit doivent être positifs et renseignés dans une seule colonne par ligne (ligne " + (index + 2) + ").");
      }
      amount = credit - debit;
    }
    if (period && (transactionDate < period.start || transactionDate > period.end)) {
      throw new Error("La date de l'opération à la ligne " + (index + 2) + " est hors de la période du relevé.");
    }
    if (amount === 0) throw new Error("Montant nul à la ligne " + (index + 2) + ".");
    const valueDate = get("value_date") ? parseBankStatementDate(get("value_date")) : null;
    const runningBalance = get("running_balance") ? parseBankStatementAmount(get("running_balance")) : null;
    return {
      line_number: index + 1,
      transaction_date: transactionDate,
      value_date: valueDate,
      description: get("description"),
      reference: get("reference") || null,
      amount,
      running_balance: runningBalance,
      external_id: get("external_id") || null,
      raw_data: Object.fromEntries(headers.map((header, column) => [header || ("column_" + (column + 1)), row[column] ?? ""])),
    };
  });
  return { headers, lines };
}


export function validateBankStatementBalances(
  lines: ParsedBankStatementLine[],
  openingBalance: number,
  closingBalance: number,
): number {
  const cents = (value: number) => Math.round(value * 100);
  const netCents = lines.reduce((sum, line) => sum + cents(line.amount), 0);
  if (Math.abs(cents(openingBalance) + netCents - cents(closingBalance)) > 1) {
    throw new Error("Le solde de clôture ne correspond pas au solde initial et aux opérations du fichier.");
  }

  // A statement must provide running balances for every row or none.
  // Partial balances cannot be validated consistently and the database RPC
  // rejects them too; fail here before uploading the evidence file.
  const hasAnyRunningBalance = lines.some((line) => line.running_balance !== null);
  const hasAllRunningBalances = lines.length > 0 && lines.every((line) => line.running_balance !== null);
  if (hasAnyRunningBalance && !hasAllRunningBalances) {
    throw new Error("Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.");
  }

  // Banks export statements in both chronological directions. Validate either
  // consistent ordering without assuming the last row is the newest transaction.
  if (hasAllRunningBalances) {
    const ascendingValid = (() => {
      let expected = cents(openingBalance);
      for (const line of lines) {
        expected += cents(line.amount);
        if (Math.abs(expected - cents(line.running_balance as number)) > 1) return false;
      }
      return Math.abs(expected - cents(closingBalance)) <= 1;
    })();
    const descendingValid = (() => {
      let expected = cents(closingBalance);
      for (const line of lines) {
        if (Math.abs(expected - cents(line.running_balance as number)) > 1) return false;
        expected -= cents(line.amount);
      }
      return Math.abs(expected - cents(openingBalance)) <= 1;
    })();
    if (!ascendingValid && !descendingValid) {
      throw new Error("Les soldes courants des lignes ne correspondent ni à un relevé croissant ni à un relevé décroissant.");
    }
  }
  return netCents / 100;
}


export type BankStatementLineCorrection = Partial<Pick<
  ParsedBankStatementLine,
  "transaction_date" | "value_date" | "description" | "reference" | "amount" | "running_balance" | "external_id"
>> & { line_number: number };

const editableStatementFields = [
  "transaction_date", "value_date", "description", "reference",
  "amount", "running_balance", "external_id",
] as const;

/**
 * Applies sparse user-reviewed patches to a server-parsed source file.
 * The original source row remains immutable in raw_data; explicit changes
 * are layered over it with field-level before/after provenance.
 */
export function applyBankStatementLineCorrections(
  sourceLines: ParsedBankStatementLine[],
  correctionsJson: string,
  period: { start: string; end: string },
  reviewedAt = new Date().toISOString(),
): ParsedBankStatementLine[] {
  if (new TextEncoder().encode(correctionsJson).byteLength > 1 * 1024 * 1024) {
    throw new Error("Les corrections dépassent la limite sécurisée de traitement.");
  }

  let submitted: unknown;
  try {
    submitted = JSON.parse(correctionsJson);
  } catch {
    throw new Error("Les corrections du relevé sont illisibles.");
  }
  if (!Array.isArray(submitted) || submitted.length > sourceLines.length) {
    throw new Error("La liste des corrections du relevé est invalide.");
  }

  const patches = new Map<number, Record<string, unknown>>();
  const allowedKeys = new Set(["line_number", ...editableStatementFields]);
  for (const candidate of submitted) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new Error("Une ligne corrigée est invalide.");
    }
    const patch = candidate as Record<string, unknown>;
    if (Object.keys(patch).some((key) => !allowedKeys.has(key))) {
      throw new Error("Une ligne contient des champs de correction non autorisés.");
    }
    const lineNumber = patch.line_number;
    if (typeof lineNumber !== "number" || !Number.isInteger(lineNumber) ||
        lineNumber < 1 || sourceLines[lineNumber - 1]?.line_number !== lineNumber) {
      throw new Error("Le numéro de ligne corrigée est invalide.");
    }
    if (patches.has(lineNumber)) {
      throw new Error("Une même ligne ne peut pas être corrigée plusieurs fois.");
    }
    patches.set(lineNumber, patch);
  }

  return sourceLines.map((source) => {
    const patch = patches.get(source.line_number);
    if (!patch || Object.keys(patch).length === 1) return source;
    const row = { ...source, ...patch };

    const transactionDate = typeof row.transaction_date === "string"
      ? parseBankStatementDate(row.transaction_date)
      : "";
    if (!transactionDate || transactionDate < period.start || transactionDate > period.end) {
      throw new Error("Une date d'opération corrigée est invalide ou hors de la période du relevé.");
    }

    const valueDate = row.value_date === null || row.value_date === ""
      ? null
      : typeof row.value_date === "string" ? parseBankStatementDate(row.value_date) : null;
    if (row.value_date !== null && row.value_date !== "" && valueDate === null) {
      throw new Error("Une date de valeur corrigée est invalide.");
    }

    const amount = row.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount === 0 || Math.round(amount * 100) !== amount * 100) {
      throw new Error("Un montant corrigé doit être non nul et comporter deux décimales maximum.");
    }

    const runningBalance = row.running_balance === null || row.running_balance === ""
      ? null
      : row.running_balance;
    if (runningBalance !== null && (typeof runningBalance !== "number" || !Number.isFinite(runningBalance) || Math.round(runningBalance * 100) !== runningBalance * 100)) {
      throw new Error("Un solde courant corrigé doit comporter deux décimales maximum.");
    }

    const description = typeof row.description === "string" ? row.description.trim() : "";
    const reference = row.reference === null || row.reference === ""
      ? null : typeof row.reference === "string" ? row.reference.trim() : undefined;
    const externalId = row.external_id === null || row.external_id === ""
      ? null : typeof row.external_id === "string" ? row.external_id.trim() : undefined;
    if (reference === undefined || externalId === undefined || description.length > 2000 ||
        (reference?.length ?? 0) > 500 || (externalId?.length ?? 0) > 255) {
      throw new Error("Un libellé, une référence ou un identifiant corrigé dépasse les limites autorisées.");
    }

    const corrected: ParsedBankStatementLine = {
      ...source,
      transaction_date: transactionDate,
      value_date: valueDate,
      description,
      reference,
      amount,
      running_balance: runningBalance,
      external_id: externalId,
    };
    const changes: Record<string, { source: unknown; corrected: unknown }> = {};
    for (const field of editableStatementFields) {
      if (source[field] !== corrected[field]) {
        changes[field] = { source: source[field], corrected: corrected[field] };
      }
    }
    if (Object.keys(changes).length) {
      corrected.raw_data = {
        ...source.raw_data,
        __magnisa_review: { reviewed_at: reviewedAt, corrections: changes },
      };
    }
    return corrected;
  });
}
