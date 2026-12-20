import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const invoicePage = readFileSync(resolve(process.cwd(), "src/app/(app)/factures/page.tsx"), "utf8");
const quotePage = readFileSync(resolve(process.cwd(), "src/app/(app)/devis/page.tsx"), "utf8");
const panels = readFileSync(resolve(process.cwd(), "src/components/commercial-progressive-panels.tsx"), "utf8");
const invoiceComposerPage = readFileSync(resolve(process.cwd(), "src/app/(app)/factures/nouvelle/page.tsx"), "utf8");
const quoteComposerPage = readFileSync(resolve(process.cwd(), "src/app/(app)/devis/nouveau/page.tsx"), "utf8");
const documentTemplatesPage = readFileSync(resolve(process.cwd(), "src/app/(app)/modeles-documents/page.tsx"), "utf8");
const ordersPage = readFileSync(resolve(process.cwd(), "src/app/(app)/commandes/page.tsx"), "utf8");

describe("UX-02 — chargement progressif des modules commerciaux", () => {
  it("affiche le squelette du module avant la résolution des données", () => {
    expect(invoicePage).toContain('<Suspense fallback={<CommercialWorkspaceSkeleton title="Factures" />}');
    expect(quotePage).toContain('<Suspense fallback={<CommercialWorkspaceSkeleton title="Devis" />}');
    expect(panels).toContain('aria-busy="true"');
    expect(panels).toContain('role="status"');
  });

  it("isole les listes et les formulaires derrière des frontières Suspense indépendantes", () => {
    expect(invoicePage).toContain("<InvoiceComposerPanel ctx={ctx}");
    expect(invoicePage).toContain("<InvoiceListPanel ctx={ctx}");
    expect(quotePage).toContain("<QuoteComposerPanel ctx={ctx}");
    expect(quotePage).toContain("<QuoteListPanel ctx={ctx}");
    expect(invoicePage.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(3);
    expect(quotePage.match(/<Suspense/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("sépare les lectures de listes et de formulaires pour éviter qu'une zone lente bloque l'autre", () => {
    expect(invoicePage).not.toContain('.from("invoices")');
    expect(invoicePage).not.toContain('.from("customers")');
    expect(quotePage).not.toContain('.from("quotes")');
    expect(quotePage).not.toContain('.from("services")');
    expect(panels).toContain("export async function InvoiceListPanel");
    expect(panels).toContain("export async function InvoiceComposerPanel");
    expect(panels).toContain("export async function QuoteListPanel");
    expect(panels).toContain("export async function QuoteComposerPanel");
  });

  it("conserve les permissions, l'isolation par organisation et les composants métier existants", () => {
    expect(invoicePage).toContain('requirePermission(ctx, "billing.view")');
    expect(quotePage).toContain('requirePermission(ctx, "sales.view")');
    expect(panels.match(/eq\("organization_id", organizationId\)/g)?.length).toBeGreaterThanOrEqual(6);
    expect(panels).toContain("<InvoiceTracker");
    expect(panels).toContain("<InvoiceBuilder");
    expect(panels).toContain("<QuoteBuilder");
    expect(panels).toContain("createInvoiceDraft");
    expect(panels).toContain("createQuoteDraft");
    expect(panels).toContain('rpc("get_commercial_pricing_settings"');
    expect(panels).toContain("priceEntryMode={priceEntryMode}");
    expect(panels).toContain("amountDisplayMode={amountDisplayMode}");
    const invoiceTracker = readFileSync(resolve(process.cwd(), "src/components/invoice-tracker.tsx"), "utf8");
    expect(invoiceTracker).toContain('amountDisplayMode!=="ttc"');
    expect(invoiceTracker).toContain('amountDisplayMode!=="ht"');
    expect(panels).toContain('select("id,number,status,issue_date,valid_until,subtotal,total,customers(name)")');
    const quoteBuilder = readFileSync(resolve(process.cwd(), "src/components/quote-builder.tsx"), "utf8");
    const invoiceBuilder = readFileSync(resolve(process.cwd(), "src/components/invoice-builder.tsx"), "utf8");
    for (const builder of [quoteBuilder, invoiceBuilder]) {
      expect(builder).toContain('amountDisplayMode!=="ttc"');
      expect(builder).toContain('amountDisplayMode!=="ht"');
      expect(builder).toContain('amountDisplayMode==="both"');
    }
    expect(invoiceComposerPage).toContain('rpc("get_commercial_pricing_settings"');
    expect(quoteComposerPage).toContain('rpc("get_commercial_pricing_settings"');
    expect(invoiceComposerPage).toContain("priceEntryMode={priceEntryMode}");
    expect(quoteComposerPage).toContain("priceEntryMode={priceEntryMode}");
    expect(documentTemplatesPage).toContain('rpc("get_commercial_pricing_settings"');
    expect(documentTemplatesPage).toContain("companyDisplayMode");
    expect(documentTemplatesPage).not.toContain('name="amount_display_mode"');
    expect(documentTemplatesPage).not.toContain('<option value="none">');
    expect(ordersPage).toContain('rpc("get_commercial_pricing_settings"');
    expect(ordersPage).toContain("priceEntryMode?.toUpperCase()");
    expect(ordersPage).toContain("disabled={!priceEntryMode}");
  });
});
