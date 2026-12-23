import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("payment and PDF production regressions", () => {
  it("qualifies receipt payment_id inside the payment RPC output-table function", () => {
    const migration = read(
      "supabase/migrations/20261223160000_fix_customer_payment_receipt_ambiguous_column.sql",
    );
    expect(migration).toContain("RETURNS TABLE(payment_id uuid, receipt_id uuid, receipt_number text)");
    expect(migration).toContain("FROM public.customer_payment_receipts AS receipt");
    expect(migration).toContain("AND receipt.payment_id = v_payment_id");
    expect(migration).not.toMatch(/AND\s+payment_id\s*=\s*v_payment_id/);
  });

  it("includes PDFKit standard fonts in both commercial and payment-receipt serverless routes", () => {
    const config = read("next.config.ts");
    expect(config).toContain('"/api/documents/*/*/pdf": pdfkitStandardFonts');
    expect(config).toContain('"/api/payments/*/receipt/pdf": pdfkitStandardFonts');
    expect(config).toContain("./node_modules/pdfkit/js/standard-fonts/**/*");
  });
});
