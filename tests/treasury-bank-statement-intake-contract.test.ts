import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Treasury statement document intake", () => {
  const component = readFileSync(resolve(process.cwd(), "src/components/treasury-bank-statement-import.tsx"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "src/app/(app)/tresorerie/page.tsx"), "utf8");
  const documentParser = readFileSync(resolve(process.cwd(), "src/lib/treasury/bank-statement-document.ts"), "utf8");
  const xlsxParser = readFileSync(resolve(process.cwd(), "src/lib/treasury/bank-statement-xlsx.ts"), "utf8");
  const packageJson = readFileSync(resolve(process.cwd(), "package.json"), "utf8");

  it("recognizes document extensions consistently in browser and server", () => {
    expect(component).toContain('const isDocument = /\\.(pdf|png|jpe?g)$/.test(extension);');
    expect(page).toContain('const isImage = /\\.(png|jpe?g)$/.test(fileName);');
  });

  it("keeps XLSX, PDF text and OCR on the reviewed statement import path", () => {
    expect(component).toContain("parseBankStatementXlsx(bytes)");
    expect(component).toContain("parseBankStatementDocument(next)");
    expect(component).toContain("Vérifier et corriger avant l'enregistrement");
    expect(page).toContain('rpc("create_financial_bank_statement"');
    expect(xlsxParser).toContain("MAX_UNCOMPRESSED_BYTES");
    expect(packageJson).toContain('"pdfjs-dist": "^6.2.108"');
    expect(documentParser).toContain("enableScripting: false");
    expect(documentParser).toContain("createOcrWorker");
    expect(documentParser).toContain("page.render({ canvas, canvasContext: context, viewport })");
    expect(documentParser).toContain("await loadingTask.destroy()");
    expect(documentParser).toContain('createWorker("fra+eng")');
    expect(documentParser).toContain("confidence: confidenceCount ? confidenceTotal / confidenceCount : 0");
    expect(component).toContain("Confiance moyenne OCR");
    expect(component).toContain("documentReviewed");
    expect(page).toContain('fd.get("document_review_confirmed") !== "true"');
    expect(page).toContain("human_reviewed_by: authData.user.id");
  });

  it("offers rear-camera capture on mobile while retaining file selection", () => {
    expect(component).toContain('capture="environment"');
    expect(component).toContain('accept=".csv,.xlsx,.pdf,.png,.jpg,.jpeg');
  });

  it("re-extracts PDF and image evidence on the server instead of trusting browser rows", () => {
    expect(page).toContain("parseBankStatementDocumentServer(bytes, extension)");
    expect(page).toContain("document_review_confirmed");
    expect(page).not.toContain('fd.get("document_lines")');
    expect(component).not.toContain('formData.set("document_lines"');
  });

  it("never turns an imported statement directly into a cash movement", () => {
    expect(component).toContain("L'import ne crée aucun encaissement ni décaissement");
    expect(page).toContain("create_financial_bank_statement");
    expect(page).not.toContain("insert({ organization_id: ctx.organizationId, financial_account_id: accountId");
  });
});
