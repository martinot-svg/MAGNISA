import { describe, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseBankStatementCsv } from "@/lib/treasury/bank-statement-csv";
import { parseBankStatementXlsx } from "@/lib/treasury/bank-statement-xlsx";
import { parseBankStatementDocumentServer } from "@/lib/treasury/bank-statement-document-server";

const mockState = vi.hoisted(() => ({ pdfHasText: true }));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        render: async () => ({ promise: Promise.resolve() }),
        getViewport: () => ({ width: 600, height: 800 }),
        getTextContent: async () => ({
          items: mockState.pdfHasText ? [{ str: "2026-12-01 Commission -45.50", transform: [1, 0, 0, 1, 10, 700] }] : [],
        }),
      }),
    }),
    destroy: async () => undefined,
  }),
}));


vi.mock("@napi-rs/canvas", () => ({
  createCanvas: (width: number, height: number) => ({
    width,
    height,
    getContext: () => ({}),
    toBuffer: () => Buffer.from("mock-png"),
  }),
}));

vi.mock("tesseract.js", () => ({
  createWorker: async () => ({
    recognize: async () => ({ data: { text: "2026-12-01 Commission -45.50", confidence: 88.5 } }),
    terminate: async () => undefined,
  }),
}));

describe("Treasury server-side statement import", () => {
  it("parses CSV rows on the server", () => {
    const parsed = parseBankStatementCsv("Date,Amount,Description\n2026-12-01,-1200.00,Frais bancaires");
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({ transaction_date: "2026-12-01", amount: -1200, description: "Frais bancaires" });
  });

  it("parses a minimal XLSX workbook on the server", () => {
    const archive = zipSync({
      "xl/workbook.xml": strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Relevé" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="worksheet"/></Relationships>'),
      "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Date</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c><c r="C1" t="inlineStr"><is><t>Description</t></is></c></row><row r="2"><c r="A2"><v>46361</v></c><c r="B2"><v>-45.50</v></c><c r="C2" t="inlineStr"><is><t>Commission</t></is></c></row></sheetData></worksheet>'),
    });
    const parsed = parseBankStatementXlsx(archive);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({ transaction_date: "2026-12-05", amount: -45.5, description: "Commission" });
  });


  it("extracts transaction lines from PDF bytes on the server", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\n");
    const parsed = await parseBankStatementDocumentServer(bytes, "pdf");
    expect(parsed.extraction).toBe("pdf-text");
    expect(parsed.pages).toBe(1);
    expect(parsed.lines[0]).toMatchObject({ transaction_date: "2026-12-01", amount: -45.5, description: "Commission" });
  });


  it("falls back to server OCR for scanned PDF pages", async () => {
    mockState.pdfHasText = false;
    try {
      const bytes = new TextEncoder().encode("%PDF-1.7\n");
      const parsed = await parseBankStatementDocumentServer(bytes, "pdf");
      expect(parsed.extraction).toBe("ocr");
      expect(parsed.pages).toBe(1);
      expect(parsed.lines[0]).toMatchObject({ transaction_date: "2026-12-01", amount: -45.5 });
    } finally {
      mockState.pdfHasText = true;
    }
  });

  it("runs OCR from original PNG bytes on the server", async () => {
    const bytes = new Uint8Array(24);
    bytes.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,100,0,0,0,100]);
    const parsed = await parseBankStatementDocumentServer(bytes, "png");
    expect(parsed.extraction).toBe("ocr");
    expect(parsed.confidence).toBe(88.5);
    expect(parsed.lines[0]).toMatchObject({ transaction_date: "2026-12-01", amount: -45.5, description: "Commission" });
  });

  it("runs OCR from original JPEG bytes on the server", async () => {
    const bytes = new Uint8Array([0xff,0xd8,0xff,0xc0,0,17,8,0,100,0,100,3,1,0x11,0,2,0x11,0,3,0x11,0,0xff,0xd9]);
    const parsed = await parseBankStatementDocumentServer(bytes, "jpg");
    expect(parsed.extraction).toBe("ocr");
    expect(parsed.lines).toHaveLength(1);
  });

  it("rejects a PDF whose bytes do not match its declared format", async () => {
    await expect(parseBankStatementDocumentServer(new Uint8Array([80,75,3,4]), "pdf"))
      .rejects.toThrow("signature PDF");
  });

  it("rejects an image whose bytes do not match its declared format", async () => {
    await expect(parseBankStatementDocumentServer(new Uint8Array([80,75,3,4]), "png"))
      .rejects.toThrow("extension PNG/JPEG");
  });
});
