import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseBankStatementCsv } from "@/lib/treasury/bank-statement-csv";
import { parseBankStatementXlsx } from "@/lib/treasury/bank-statement-xlsx";
import { parseBankStatementDocumentServer } from "@/lib/treasury/bank-statement-document-server";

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
      "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Date</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c><c r="C1" t="inlineStr"><is><t>Description</t></is></c></row><row r="2"><c r="A2"><v>46357</v></c><c r="B2"><v>-45.50</v></c><c r="C2" t="inlineStr"><is><t>Commission</t></is></c></row></sheetData></worksheet>'),
    });
    const parsed = parseBankStatementXlsx(archive);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({ transaction_date: "2026-12-05", amount: -45.5, description: "Commission" });
  });

  it("rejects a PDF whose bytes do not match its declared format", async () => {
    await expect(parseBankStatementDocumentServer(new Uint8Array([80,75,3,4]), "pdf"))
      .rejects.toThrow("signature PDF");
  });

  it("rejects an image whose bytes do not match its declared format", async () => {
    await expect(parseBankStatementDocumentServer(new Uint8Array([80,75,3,4]), "png"))
      .rejects.toThrow("signature PNG/JPEG");
  });
});
