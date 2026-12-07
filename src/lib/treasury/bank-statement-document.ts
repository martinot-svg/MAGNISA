import { parseBankStatementCsv, type ParsedBankStatementCsv } from "@/lib/treasury/bank-statement-csv";

export type DocumentParseResult = ParsedBankStatementCsv & {
  extraction: "pdf-text" | "ocr";
  pages: number;
  extractedText: string;
  confidence: number | null;
};

const MAX_PAGES = 20;
const MAX_TEXT_LENGTH = 2_000_000;
const DATE_PATTERN = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/. -]\d{1,2}[/. -]\d{4})\b/;
const AMOUNT_PATTERN = /-?\d[\d\u00a0 ]*(?:[.,]\d{2})(?!\d)/g;

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

export function parseBankStatementExtractedText(text: string): ParsedBankStatementCsv {
  const rows: string[][] = [["Date", "Amount", "Description"]];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line || /\b(date|libell[eé]|description|solde précédent|total)\b/i.test(line)) continue;
    const date = line.match(DATE_PATTERN);
    if (!date || date.index === undefined) continue;
    const remainder = line.slice(date.index + date[0].length);
    const amounts = [...remainder.matchAll(AMOUNT_PATTERN)];
    if (!amounts.length) continue;
    const amountMatch = amounts[0];
    const amount = amountMatch[0].replace(/[\u00a0 ]/g, "");
    const description = remainder.slice(0, amountMatch.index).trim() || "Opération extraite du relevé";
    rows.push([date[0], amount, description]);
    if (rows.length > 5001) throw new Error("Le document dépasse la limite de 5 000 opérations.");
  }
  if (rows.length < 2) {
    throw new Error("Aucune opération bancaire exploitable n'a été détectée. Vérifie le document ou sa qualité.");
  }
  return parseBankStatementCsv(rows.map((row) => row.map(csvCell).join(",")).join("\n"));
}

async function createOcrWorker() {
  const { createWorker } = await import("tesseract.js");
  return createWorker("fra+eng");
}

export async function parseBankStatementDocument(file: File): Promise<DocumentParseResult> {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("Le document est vide ou dépasse 10 Mo.");
  const name = file.name.toLowerCase();
  const isPdf = name.endsWith(".pdf");
  const isImage = /\.(png|jpe?g)$/.test(name);
  if (!isPdf && !isImage) throw new Error("Format documentaire non pris en charge.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  let pages = 1;

  if (isPdf) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString();
    const loadingTask = pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableScripting: false } as Parameters<typeof pdfjs.getDocument>[0]);
    const pdfDocument = await loadingTask.promise;
    pages = pdfDocument.numPages;
    if (pages < 1 || pages > MAX_PAGES) {
      await loadingTask.destroy();
      throw new Error("Le PDF doit contenir entre 1 et 20 pages.");
    }
    const textPages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pages; pageNumber++) {
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items.filter((item): item is typeof item & { str: string; transform: number[] } =>
        "str" in item && "transform" in item && typeof item.str === "string" && Array.isArray(item.transform)
      );
      const lines = new Map<number, { x: number; text: string }[]>();
      for (const item of items) {
        const y = Math.round(item.transform[5] / 2) * 2;
        const line = lines.get(y) ?? [];
        line.push({ x: item.transform[4], text: item.str });
        lines.set(y, line);
      }
      textPages.push([...lines.entries()].sort((a, b) => b[0] - a[0])
        .map(([, parts]) => parts.sort((a, b) => a.x - b.x).map((part) => part.text).join(" "))
        .join("\n"));
    }
    await loadingTask.destroy();
    text = textPages.join("\n");
  } else {
    text = "";
  }

  if (text.length > MAX_TEXT_LENGTH) throw new Error("Le texte extrait dépasse la limite autorisée.");
  try {
    if (isPdf) {
      const parsed = parseBankStatementExtractedText(text);
      if (parsed.lines.length > 0) return { ...parsed, extraction: "pdf-text", pages, extractedText: text.slice(0, MAX_TEXT_LENGTH) , confidence: null };
    }
  } catch (error) {
    if (!isPdf) throw error;
  }

  const worker = await createOcrWorker();
  try {
    const recognized: string[] = [];
    let confidenceTotal = 0;
    let confidenceCount = 0;
    if (isImage) {
      const bitmap = await createImageBitmap(file);
      try {
        if (bitmap.width * bitmap.height > 40_000_000) throw new Error("Image trop grande pour le traitement OCR sécurisé.");
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Impossible de préparer l'image pour l'OCR.");
        context.drawImage(bitmap, 0, 0);
        const result = await worker.recognize(canvas);
        recognized.push(result.data.text);
        if (Number.isFinite(result.data.confidence)) { confidenceTotal += result.data.confidence; confidenceCount++; }
      } finally {
        bitmap.close();
      }
    } else {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString();
      const loadingTask = pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableScripting: false } as Parameters<typeof pdfjs.getDocument>[0]);
      const pdfDocument = await loadingTask.promise;
      try {
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
          const page = await pdfDocument.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1.6 });
          if (viewport.width * viewport.height > 40_000_000) throw new Error("Une page PDF est trop grande pour le traitement OCR sécurisé.");
          const canvas = globalThis.document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Impossible de préparer une page PDF pour l'OCR.");
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          const result = await worker.recognize(canvas);
          recognized.push(result.data.text);
          if (Number.isFinite(result.data.confidence)) { confidenceTotal += result.data.confidence; confidenceCount++; }
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        await loadingTask.destroy();
      }
    }
    const extractedText = recognized.join("\n");
    if (extractedText.length > MAX_TEXT_LENGTH) throw new Error("Le texte OCR dépasse la limite autorisée.");
    const parsed = parseBankStatementExtractedText(extractedText);
    return { ...parsed, extraction: "ocr", pages, extractedText, confidence: confidenceCount ? confidenceTotal / confidenceCount : 0 };
  } finally {
    await worker.terminate();
  }
}
