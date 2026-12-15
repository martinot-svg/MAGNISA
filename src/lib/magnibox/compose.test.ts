import { describe, expect, it, vi } from "vitest";
import { validateComposeReferences, type ComposePayload } from "./compose";

function compose(overrides: Partial<ComposePayload> = {}): ComposePayload {
  return {
    to: "client@example.com",
    cc: "",
    bcc: "",
    subject: "Document",
    body: "Bonjour",
    attachments: [],
    ...overrides,
  };
}

function scopedSupabase(validTables: string[]) {
  const calls: Array<{ table: string; column: string; value: string }> = [];
  const client = {
    from(table: string) {
      return {
        select() { return this; },
        eq(column: string, value: string) {
          calls.push({ table, column, value });
          return this;
        },
        async maybeSingle() {
          return validTables.includes(table) ? { data: { id: "record-id" }, error: null } : { data: null, error: null };
        },
      };
    },
  };
  return { client, calls };
}

describe("validateComposeReferences", () => {
  it("checks every supplied business reference against the active organization", async () => {
    const { client, calls } = scopedSupabase([
      "customers", "quotes", "invoices", "projects", "credit_notes", "payments",
    ]);
    await expect(validateComposeReferences(client, "org-a", compose({
      customerId: "customer-a",
      quoteId: "quote-a",
      invoiceId: "invoice-a",
      projectId: "project-a",
      creditNoteId: "credit-a",
      paymentId: "payment-a",
    }))).resolves.toBeUndefined();

    expect(calls).toHaveLength(12);
    expect(calls.filter((call) => call.column === "organization_id").every((call) => call.value === "org-a")).toBe(true);
  });

  it("rejects a reference that is absent or invisible in the active organization", async () => {
    const { client } = scopedSupabase(["customers"]);
    await expect(validateComposeReferences(client, "org-a", compose({
      customerId: "customer-a",
      invoiceId: "invoice-from-another-org",
    }))).rejects.toThrow("n'appartient pas à cette entreprise");
  });

  it("fails closed when a reference lookup returns an error", async () => {
    const client = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: null, error: new Error("RLS denied") }; },
        };
      },
    };
    await expect(validateComposeReferences(client, "org-a", compose({
      projectId: "project-a",
    }))).rejects.toThrow("référence métier");
  });

  it("does not issue lookups when no business references are attached", async () => {
    const from = vi.fn();
    await expect(validateComposeReferences({ from }, "org-a", compose())).resolves.toBeUndefined();
    expect(from).not.toHaveBeenCalled();
  });
});
