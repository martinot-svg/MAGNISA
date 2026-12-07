import type { ParsedBankStatementCsv } from "@/lib/treasury/bank-statement-csv";
import { parseBankStatementExtractedText } from "@/lib/treasury/bank-statement-document";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 20;
const MAX_TEXT_LENGTH = 2_000_000;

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
  const png = bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  const jpeg = bytes.length >= 4 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
  if ((extension === "png" && !png) || (extension === "jpg" && !jpeg) || (!png && !jpeg)) {
    throw new Error("Le contenu du fichier ne correspond pas à son extension PNG/JPEG.");
  }
  let width = 0;
  let height = 0;
  if (png) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (new TextDecoder().decode(bytes.subarray(12, 16)) !== "IHDR") throw new Error("En-tête PNG invalide.");
    width = view.getUint32(16, false);
    height = view.getUint32(20, false);
  } else {
    let offset = 2;
    const startOfFrame = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) { offset++; continue; }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
      if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
      if (startOfFrame.has(marker)) {
        if (segmentLength < 7) break;
        height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        break;
      }
      offset += segmentLength;
    }
  }
  if (!width || !height || width * height > 40_000_000) {
    throw new Error("Dimensions d'image invalides ou supérieures à 40 millions de pixels.");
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
      try {
        const parsed = parseBankStatementExtractedText(text);
        if (parsed.lines.length > 0) {
          return { ...parsed, extraction: "pdf-text", pages: document.numPages, confidence: null };
        }
      } catch {
        // A scanned PDF has no usable text layer; OCR the original PDF pages below.
      }

      const [{ createCanvas }, { createWorker }] = await Promise.all([
        import("@napi-rs/canvas"),
        import("tesseract.js"),
      ]);
      const worker = await createWorker("fra+eng");
      try {
        const recognized: string[] = [];
        let confidenceTotal = 0;
        let confidenceCount = 0;
        let totalPixels = 0;
        for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
          const page = await document.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1.5 });
          const width = Math.ceil(viewport.width);
          const height = Math.ceil(viewport.height);
          const pixels = width * height;
          totalPixels += pixels;
          if (!width || !height || pixels > 20_000_000 || totalPixels > 80_000_000) {
            throw new Error("Le PDF dépasse les limites de résolution autorisées pour l'OCR.");
          }
          const canvas = createCanvas(width, height);
          const context = canvas.getContext("2d");
          await page.render({
            canvas: canvas as unknown as HTMLCanvasElement,
            canvasContext: context as unknown as CanvasRenderingContext2D,
            viewport,
          }).promise;
          const result = await worker.recognize(canvas.toBuffer("image/png"));
          recognized.push(result.data.text);
          if (Number.isFinite(result.data.confidence)) {
            confidenceTotal += result.data.confidence;
            confidenceCount++;
          }
          canvas.width = 0;
          canvas.height = 0;
        }
        const extractedText = recognized.join("\n");
        if (extractedText.length > MAX_TEXT_LENGTH) throw new Error("Le texte OCR dépasse la limite autorisée.");
        const parsed = parseBankStatementExtractedText(extractedText);
        return {
          ...parsed,
          extraction: "ocr",
          pages: document.numPages,
          confidence: confidenceCount ? confidenceTotal / confidenceCount : 0,
        };
      } finally {
        await worker.terminate();
      }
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
