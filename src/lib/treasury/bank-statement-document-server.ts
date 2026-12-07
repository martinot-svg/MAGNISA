import { parseBankStatementCsv, type ParsedBankStatementCsv } from "@/lib/treasury/bank-statement-csv";
import { parseBankStatementExtractedText } from "@/lib/treasury/bank-statement-document";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 20;
const MAX_TEXT_LENGTH = 2_000_000;
const MAX_IMAGE_PIXELS = 40_000_000;

export type ServerDocumentParseResult = ParsedBankStatementCsv & {
  extraction: "pdf-text" | "ocr";
  pages: number;
  confidence: number | null;
};

function assertPdf(bytes: Uint8Array) {
  if (bytes.length < 8 || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new Error("Le fichier ne possède pas une signature PDF valide.");
  }
}

function assertImage(bytes: Uint8Array, extension: string) {
  const png = bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  const jpeg = bytes.length >= 3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
  if ((extension === "png" && !png) || (extension === "jpg" && !jpeg) || (!png && !jpeg)) {
    throw new Error("Le contenu du fichier ne correspond pas à son extension PNG/JPEG.");
  }
}

export async function parseBankStatementDocumentServer(
  bytes: Uint8Array,
  extension: "pdf" | "png" | "jpg",
): Promise<ServerDocumentParseResult> {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error("Le document est vide ou dépasse 10 Mo.");
  if (extension === "pdf") {
    assertPdf(bytes);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, enableScripting: false } as Parameters<typeof pdfjs.getDocument>[0]);
    const document = await task.promise;
    try {
      if (document.numPages < 1 || document.numPages > MAX_PDF_PAGES) {
        throw new Error("Le PDF doit contenir entre 1 et 20 pages.");
      }
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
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
        pages.push([...lines.entries()].sort((a,b)=>b[0]-a[0])
          .map(([,parts])=>parts.sort((a,b)=>a.x-b.x).map(part=>part.text).join(" ")).join("\n"));
      }
      const text = pages.join("\n");
      if (text.length > MAX_TEXT_LENGTH) throw new Error("Le texte extrait dépasse la limite autorisée.");
      const parsed = parseBankStatementExtractedText(text);
      return { ...parsed, extraction: "pdf-text", pages: document.numPages, confidence: null };
    } finally {
      await task.destroy();
    }
  }

  assertImage(bytes, extension);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("fra+eng");
  try {
    const result = await worker.recognize(Buffer.from(bytes));
    const text = result.data.text;
    if (text.length > MAX_TEXT_LENGTH) throw new Error("Le texte OCR dépasse la limite autorisée.");
    const parsed = parseBankStatementExtractedText(text);
    const confidence = Number.isFinite(result.data.confidence) ? result.data.confidence : 0;
    return { ...parsed, extraction: "ocr", pages: 1, confidence };
  } finally {
    await worker.terminate();
  }
}
