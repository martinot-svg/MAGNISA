import { describe, expect, it, vi } from "vitest";
import { parseComposeForm, validateComposeLimits, validateComposeReferences, type ComposePayload } from "./compose";

function compose(overrides: Partial<ComposePayload> = {}): ComposePayload {
  return {
    to: "client@example.com",
    cc: "",
    bcc: "",
    subject: "Document",
    body: "Bonjour",
    requestId: "123e4567-e89b-42d3-a456-426614174000",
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


describe("validateComposeLimits", () => {
  it("allows up to twenty distinct recipients across To, Cc and Bcc", () => {
    const to = Array.from({ length: 10 }, (_, i) => `to${i}@example.com`).join(",");
    const cc = Array.from({ length: 5 }, (_, i) => `cc${i}@example.com`).join(",");
    const bcc = Array.from({ length: 5 }, (_, i) => `bcc${i}@example.com`).join(",");
    expect(() => validateComposeLimits(to, cc, bcc, 5)).not.toThrow();
  });

  it("rejects more than twenty recipients", () => {
    const to = Array.from({ length: 21 }, (_, i) => `to${i}@example.com`).join(",");
    expect(() => validateComposeLimits(to, "", "", 0)).toThrow("nombre ou la longueur");
  });

  it("rejects duplicate recipients across recipient fields", () => {
    expect(() => validateComposeLimits("same@example.com", "SAME@example.com", "", 0))
      .toThrow("apparaît plusieurs fois");
  });

  it("rejects recipient addresses longer than the email transport limit", () => {
    const longLocalPart = "a".repeat(245) + "@example.com";
    expect(() => validateComposeLimits(longLocalPart, "", "", 0)).toThrow("nombre ou la longueur");
  });

  it("rejects more than five non-empty attachments", () => {
    expect(() => validateComposeLimits("client@example.com", "", "", 6))
      .toThrow("limite de 5 pièces jointes");
  });
});


describe("parseComposeForm idempotency key", () => {
  it("requires a valid UUID request key before Gmail can be called", async () => {
    const form = new FormData();
    form.set("to", "client@example.com");
    form.set("subject", "Document");
    form.set("body", "Bonjour");
    form.set("requestId", "not-a-uuid");
    await expect(parseComposeForm(form)).rejects.toThrow("Référence de demande invalide");
  });

  it("retains the client request key in the validated compose payload", async () => {
    const form = new FormData();
    form.set("to", "client@example.com");
    form.set("subject", "Document");
    form.set("body", "Bonjour");
    form.set("requestId", "123e4567-e89b-42d3-a456-426614174000");
    await expect(parseComposeForm(form)).resolves.toMatchObject({
      requestId: "123e4567-e89b-42d3-a456-426614174000",
    });
  });
});
