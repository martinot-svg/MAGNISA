import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseBankStatementXlsx } from "../src/lib/treasury/bank-statement-xlsx";

function workbookFixture(): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    "xl/workbook.xml": strToU8('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Relevé" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8('<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Date</t></si><si><t>Montant</t></si><si><t>Libellé</t></si><si><t>Solde</t></si><si><t>Virement client</t></si></sst>'),
    "xl/worksheets/sheet1.xml": strToU8('<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row><row r="2"><c r="A2"><v>46357</v></c><c r="B2"><v>100</v></c><c r="C2" t="s"><v>4</v></c><c r="D2"><v>1100</v></c></row></sheetData></worksheet>'),
  };
  return zipSync(files);
}

describe("bank statement XLSX parser", () => {
  it("reads the first worksheet, shared strings, numeric amounts and Excel date serials", () => {
    const result = parseBankStatementXlsx(workbookFixture());
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({
      transaction_date: "2026-12-01",
      amount: 100,
      description: "Virement client",
      running_balance: 1100,
    });
  });

  it("rejects files without an XLSX ZIP signature", () => {
    expect(() => parseBankStatementXlsx(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toThrow(/signature XLSX/);
  });

  it("rejects malformed archives and workbooks without worksheet structure", () => {
    expect(() => parseBankStatementXlsx(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x01]))).toThrow(/corrompu|Office valide|répertoire ZIP valide/);
    expect(() => parseBankStatementXlsx(zipSync({ "not-a-workbook.txt": strToU8("nope") }))).toThrow(/structure Office valide/);
  });
});
