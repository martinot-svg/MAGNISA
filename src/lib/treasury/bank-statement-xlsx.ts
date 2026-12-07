import { strFromU8, unzipSync } from "fflate";
import { parseBankStatementCsv, type ParsedBankStatementCsv } from "@/lib/treasury/bank-statement-csv";

const MAX_UNCOMPRESSED_BYTES = 40 * 1024 * 1024;
const MAX_ROWS = 5001;

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1]?.toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[entity.toLowerCase()] ?? "";
  });
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp("(?:^|\\s)" + name + '="([^"]*)"'));
  return match ? decodeXml(match[1]) : null;
}

function columnIndex(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) throw new Error("Référence de cellule XLSX invalide.");
  let index = 0;
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
}

function cellText(cell: string, sharedStrings: string[]): string {
  const type = attribute(cell.slice(0, cell.indexOf(">") + 1), "t");
  if (type === "inlineStr") {
    return [...cell.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1])).join("");
  }
  const value = cell.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1];
  if (value === undefined) return "";
  const decoded = decodeXml(value);
  if (type === "s") {
    const index = Number(decoded);
    return Number.isInteger(index) && index >= 0 ? sharedStrings[index] ?? "" : "";
  }
  if (type === "b") return decoded === "1" ? "TRUE" : "FALSE";
  return decoded;
}

function excelSerialToDate(value: string): string | null {
  if (!/^\d{1,6}(?:\.\d+)?$/.test(value)) return null;
  const serial = Number(value);
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function quoteCsv(value: string): string {
  return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

export function parseBankStatementXlsx(bytes: Uint8Array): ParsedBankStatementCsv {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error("Le fichier XLSX est vide ou dépasse 10 Mo.");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || ![0x03, 0x05, 0x07].includes(bytes[2])) {
    throw new Error("Le fichier ne possède pas une signature XLSX valide.");
  }

  let archive: Record<string, Uint8Array>;
  try {
    archive = unzipSync(bytes);
  } catch {
    throw new Error("Le classeur XLSX est corrompu ou illisible.");
  }
  const entries = Object.entries(archive);
  const uncompressedSize = entries.reduce((total, [name, data]) => total + name.length + data.length, 0);
  if (uncompressedSize > MAX_UNCOMPRESSED_BYTES) throw new Error("Le classeur XLSX décompressé dépasse la limite de sécurité de 40 Mo.");
  const files = new Map(entries.map(([name, data]) => [name.replace(/^\//, ""), strFromU8(data)]));
  const workbook = files.get("xl/workbook.xml");
  const relationships = files.get("xl/_rels/workbook.xml.rels");
  if (!workbook || !relationships) throw new Error("Le classeur XLSX ne contient pas de structure Office valide.");

  const sheetTag = workbook.match(/<sheet\b[^>]*\/>|<sheet\b[^>]*>/)?.[0];
  const relationId = sheetTag && (attribute(sheetTag, "r:id") ?? attribute(sheetTag, "id"));
  if (!relationId) throw new Error("Aucune feuille de calcul exploitable n'a été trouvée.");
  const relation = [...relationships.matchAll(/<Relationship\b[^>]*\/>|<Relationship\b[^>]*>/g)]
    .map((match) => match[0])
    .find((tag) => attribute(tag, "Id") === relationId);
  const target = relation && attribute(relation, "Target");
  if (!target || target.startsWith("http:") || target.startsWith("https:") || target.includes("..")) {
    throw new Error("La première feuille du classeur possède une référence invalide.");
  }
  const sheetPath = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
  const sheet = files.get(sheetPath);
  if (!sheet) throw new Error("Impossible de lire la première feuille du classeur.");

  const sharedXml = files.get("xl/sharedStrings.xml");
  const sharedStrings = sharedXml
    ? [...sharedXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((match) =>
        [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((part) => decodeXml(part[1])).join(""))
      )
    : [];

  const rows = [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)];
  if (rows.length < 2) throw new Error("La première feuille doit contenir un en-tête et au moins une opération.");
  if (rows.length > MAX_ROWS) throw new Error("Le relevé dépasse la limite de 5 000 lignes.");

  const matrix = rows.map((rowMatch) => {
    const row: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>|<c\b[^>]*\/>/g)) {
      const cell = cellMatch[0];
      const startTag = cell.slice(0, cell.indexOf(">") + 1);
      const reference = attribute(startTag, "r");
      if (!reference) continue;
      const index = columnIndex(reference);
      if (index > 255) throw new Error("Le relevé contient une colonne au-delà de la limite autorisée.");
      row[index] = cellText(cell, sharedStrings);
    }
    return row;
  });

  const headers = (matrix[0] ?? []).map((value) => value?.trim() ?? "");
  const normalized = headers.map((value) => value.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_"));
  const dateColumns = new Set(["date", "transaction_date", "date_operation", "value_date", "date_valeur"]);
  const csv = matrix.map((row, rowIndex) => {
    const values = headers.map((_header, column) => {
      const value = row[column] ?? "";
      if (rowIndex > 0 && dateColumns.has(normalized[column]) && value) {
        return excelSerialToDate(value) ?? value;
      }
      return value;
    });
    return values.map(quoteCsv).join(",");
  }).join("\n");
  return parseBankStatementCsv(csv);
}
