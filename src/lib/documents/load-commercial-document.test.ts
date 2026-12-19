import { describe, expect, it, vi } from "vitest";
import { loadCommercialDocument } from "./load-commercial-document";

function query(result: { data?: unknown; error?: unknown }) {
  const builder: any = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => result),
    single: vi.fn(async () => result),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

function createSupabase(results: Record<string, { data?: unknown; error?: unknown }>) {
  const builders: Record<string, any[]> = {};
  return {
    builders,
    client: {
      from: vi.fn((table: string) => {
        const builder = query(results[table] || { data: [] });
        (builders[table] ||= []).push(builder);
        return builder;
      }),
      rpc: vi.fn(async () => results.__pricing || { data: null, error: null }),
    },
  };
}

describe("loadCommercialDocument", () => {
  it("loads a tenant-scoped invoice and its supporting data", async () => {
    const document = { id: "invoice-1", organization_id: "org-a", customers: { name: "Client" } };
    const lines = [{ id: "line-1" }];
    const setup = createSupabase({
      invoices: { data: document },
      invoice_lines: { data: lines },
      organizations: { data: { name: "Entreprise", currency: "MGA" } },
      company_settings_member_view: { data: { legal_name: "Entreprise" } },
      document_templates: { data: { configuration: {} } },
      document_appearance_snapshots: { data: null },
    });

    const result = await loadCommercialDocument(setup.client, "org-a", "invoice", "invoice-1");

    expect(result?.doc).toBe(document);
    expect(result?.lines).toBe(lines);
    expect(setup.client.from).toHaveBeenCalledWith("invoices");
    expect(setup.client.from).toHaveBeenCalledWith("invoice_lines");

    expect(setup.builders.invoices[0].select).toHaveBeenCalledOnce();
    expect(setup.builders.invoices[0].eq).toHaveBeenNthCalledWith(1, "organization_id", "org-a");
    expect(setup.builders.invoices[0].eq).toHaveBeenNthCalledWith(2, "id", "invoice-1");

    expect(setup.builders.invoice_lines[0].eq).toHaveBeenCalledWith("organization_id", "org-a");
    expect(setup.builders.invoice_lines[0].eq).toHaveBeenCalledWith("invoice_id", "invoice-1");
    expect(setup.builders.invoice_lines[0].order).toHaveBeenCalledWith("sort_order");

    expect(setup.builders.organizations[0].eq).toHaveBeenCalledWith("id", "org-a");
    expect(setup.builders.company_settings_member_view[0].eq)
      .toHaveBeenCalledWith("organization_id", "org-a");
    expect(setup.builders.document_templates[0].eq)
      .toHaveBeenCalledWith("organization_id", "org-a");
    expect(setup.builders.document_templates[0].limit).toHaveBeenCalledWith(1);
    expect(setup.builders.document_appearance_snapshots[0].eq)
      .toHaveBeenCalledWith("organization_id", "org-a");
    expect(setup.builders.document_appearance_snapshots[0].eq)
      .toHaveBeenCalledWith("document_id", "invoice-1");
  });


  it("uses the company display mode for drafts without changing historical finalized documents", async () => {
    const setup = createSupabase({
      invoices: { data: { id: "draft-1", status: "draft" } },
      invoice_lines: { data: [] },
      organizations: { data: { name: "Entreprise", currency: "MGA" } },
      company_settings_member_view: { data: null },
      document_templates: { data: { configuration: { amountDisplayMode: "ht" } } },
      document_appearance_snapshots: { data: null },
      __pricing: { data: [{ price_entry_mode: "ttc", amount_display_mode: "both" }] },
    });
    const result = await loadCommercialDocument(setup.client, "org-a", "invoice", "draft-1");
    expect(result?.template?.configuration.amountDisplayMode).toBe("both");

    const historical = createSupabase({
      invoices: { data: { id: "issued-1", status: "issued" } },
      invoice_lines: { data: [] },
      organizations: { data: { name: "Entreprise", currency: "MGA" } },
      company_settings_member_view: { data: null },
      document_templates: { data: { configuration: { amountDisplayMode: "ht" } } },
      document_appearance_snapshots: { data: null },
      __pricing: { data: [{ price_entry_mode: "ttc", amount_display_mode: "both" }] },
    });
    const historicalResult = await loadCommercialDocument(historical.client, "org-a", "invoice", "issued-1");
    expect(historicalResult?.template?.configuration.amountDisplayMode).toBe("ht");
  });

  it("prefers the immutable pricing snapshot for finalized documents", async () => {
    const setup = createSupabase({
      invoices: { data: { id: "issued-2", status: "issued", commercial_pricing_snapshot: { amount_display_mode: "ttc" } } },
      invoice_lines: { data: [] },
      organizations: { data: { name: "Entreprise", currency: "MGA" } },
      company_settings_member_view: { data: null },
      document_templates: { data: { configuration: { amountDisplayMode: "ht" } } },
      document_appearance_snapshots: { data: null },
      __pricing: { data: [{ price_entry_mode: "ht", amount_display_mode: "both" }] },
    });
    const result = await loadCommercialDocument(setup.client, "org-a", "invoice", "issued-2");
    expect(result?.template?.configuration.amountDisplayMode).toBe("ttc");
  });

  it("returns null when the requested document does not exist", async () => {
    const setup = createSupabase({
      quotes: { data: null },
      quote_lines: { data: [] },
      organizations: { data: { name: "Entreprise", currency: "MGA" } },
      company_settings_member_view: { data: null },
      document_templates: { data: null },
      document_appearance_snapshots: { data: null },
    });

    await expect(loadCommercialDocument(setup.client, "org-a", "quote", "missing")).resolves.toBeNull();
  });

  it("fails closed when any required read fails", async () => {
    const setup = createSupabase({
      invoices: { data: { id: "invoice-1" } },
      invoice_lines: { data: [], error: { message: "permission denied" } },
      organizations: { data: { name: "Entreprise", currency: "MGA" } },
      company_settings_member_view: { data: null },
      document_templates: { data: null },
      document_appearance_snapshots: { data: null },
    });

    await expect(loadCommercialDocument(setup.client, "org-a", "invoice", "invoice-1"))
      .rejects.toThrow("Impossible de charger toutes les données nécessaires au document.");
  });
});
