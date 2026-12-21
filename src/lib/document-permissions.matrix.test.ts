import { describe, expect, it } from "vitest";
import {
  DOCUMENT_PERMISSIONS,
  canDocumentAction,
  roleDocumentPermission,
  roleDocumentScope,
} from "./document-permissions";

const roles = [
  "owner", "admin", "director", "finance_manager", "accountant",
  "sales", "cashier", "hr", "auditor", "employee", "viewer",
] as const;
const scopes = ["quote", "invoice", "payslip", "report", "supplier_invoice", "purchase_order", "goods_receipt", "customer_payment"] as const;

function createSupabase(roleAllowed: boolean | null = null, userAllowed: boolean | null = null) {
  const calls: string[] = [];
  return {
    calls,
    from(table: string) {
      calls.push(table);
      const allowed = table === "role_permissions" ? roleAllowed : userAllowed;
      const query: any = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: (allowed === null ? null : { allowed }) as { allowed: boolean } | null,
          error: null as Error | null,
        }),
      };
      return query;
    },
  };
}

describe("Matrice documentaire exhaustive", () => {
  it("couvre chaque combinaison rôle, périmètre et permission", async () => {
    for (const role of roles) {
      for (const scope of scopes) {
        for (const permission of DOCUMENT_PERMISSIONS) {
          const supabase = createSupabase();
          const allowed = await canDocumentAction(
            { organizationId: "org_A", role, user: { id: "user_A" }, supabase },
            permission,
            scope,
          );
          expect(allowed).toBe(
            roleDocumentScope(role, scope) && roleDocumentPermission(role, permission),
          );
          if (!roleDocumentScope(role, scope)) {
            expect(supabase.calls).toEqual([]);
          }
        }
      }
    }
  });

  it("réserve les fiches fournisseurs aux fonctions financières et aux auditeurs", () => {
    expect(roleDocumentScope("accountant", "supplier_invoice")).toBe(true);
    expect(roleDocumentScope("finance_manager", "supplier_invoice")).toBe(true);
    expect(roleDocumentScope("auditor", "supplier_invoice")).toBe(true);
    expect(roleDocumentScope("sales", "supplier_invoice")).toBe(false);
    expect(roleDocumentScope("hr", "supplier_invoice")).toBe(false);
    expect(roleDocumentScope("employee", "supplier_invoice")).toBe(false);
  });

  it("réserve les bons de commande aux fonctions financières et aux auditeurs", () => {
    expect(roleDocumentScope("accountant", "purchase_order")).toBe(true);
    expect(roleDocumentScope("finance_manager", "purchase_order")).toBe(true);
    expect(roleDocumentScope("auditor", "purchase_order")).toBe(true);
    expect(roleDocumentScope("sales", "purchase_order")).toBe(false);
    expect(roleDocumentScope("hr", "purchase_order")).toBe(false);
    expect(roleDocumentScope("employee", "purchase_order")).toBe(false);
  });

  it("réserve les bons de réception aux fonctions financières et aux auditeurs", () => {
    expect(roleDocumentScope("accountant", "goods_receipt")).toBe(true);
    expect(roleDocumentScope("finance_manager", "goods_receipt")).toBe(true);
    expect(roleDocumentScope("auditor", "goods_receipt")).toBe(true);
    expect(roleDocumentScope("sales", "goods_receipt")).toBe(false);
    expect(roleDocumentScope("hr", "goods_receipt")).toBe(false);
    expect(roleDocumentScope("employee", "goods_receipt")).toBe(false);
  });

  it("autorise le périmètre reçu de paiement aux fonctions de caisse et de finance", () => {
    expect(roleDocumentScope("cashier", "customer_payment")).toBe(true);
    expect(roleDocumentScope("accountant", "customer_payment")).toBe(true);
    expect(roleDocumentScope("finance_manager", "customer_payment")).toBe(true);
    expect(roleDocumentScope("sales", "customer_payment")).toBe(false);
    expect(roleDocumentScope("hr", "customer_payment")).toBe(false);
  });

  it("une exception positive ne contourne pas une interdiction du rôle", async () => {
    const supabase = createSupabase(null, true);
    const allowed = await canDocumentAction(
      { organizationId: "org_A", role: "viewer", user: { id: "user_A" }, supabase },
      "documents.export",
      "invoice",
    );
    expect(allowed).toBe(false);
  });

  it("un refus individuel prévaut sur les droits du propriétaire", async () => {
    const supabase = createSupabase(null, false);
    const allowed = await canDocumentAction(
      { organizationId: "org_A", role: "owner", user: { id: "user_A" }, supabase },
      "documents.export",
      "invoice",
    );
    expect(allowed).toBe(false);
    expect(supabase.calls).toEqual(["role_permissions", "user_document_permissions"]);
  });

  it("un refus de rôle prévaut sur un éventuel droit individuel", async () => {
    const supabase = createSupabase(false, true);
    const allowed = await canDocumentAction(
      { organizationId: "org_A", role: "owner", user: { id: "user_A" }, supabase },
      "documents.export",
      "invoice",
    );
    expect(allowed).toBe(false);
    expect(supabase.calls).toEqual(["role_permissions"]);
  });
});
