import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  role: "viewer",
  organizationId: "org-a",
  calls: [] as string[],
  queryError: null as Error | null,
  queryErrorTable: null as string | null,
  documentData: null as any,
  lineData: [] as any[],
  permissionOverrides: {} as Record<string, boolean>,
  permissionChecks: [] as string[],
}));

vi.mock("@/lib/current-org", () => ({
  requireOrganization: async () => ({
    organizationId: fixture.organizationId,
    role: fixture.role,
    user: { id: "member-a" },
    supabase: {
      from: (table: string) => {
        fixture.calls.push(table);
        const result = () => {
          if (fixture.queryError && fixture.queryErrorTable === table) return { data: null, error: fixture.queryError };
          if (table === "role_permissions" || table === "user_document_permissions") {
            const allowed = fixture.permissionOverrides[String(filters.permission_key || "")];
            return allowed === undefined
              ? { data: null, error: null }
              : { data: { allowed }, error: null };
          }
          if (table === "invoices" || table === "quotes") return { data: fixture.documentData, error: null };
          if (table === "invoice_lines" || table === "quote_lines") return { data: fixture.lineData, error: null };
          if (table === "organizations") return { data: { name: "QA", currency: "MGA" }, error: null };
          return { data: null, error: null };
        };
        const filters: Record<string, string> = {};
        const query: any = {
          select: () => query,
          eq: (column: string, value: string) => {
            filters[column] = value;
            if (column === "permission_key") fixture.permissionChecks.push(value);
            return query;
          },
          order: () => query,
          limit: () => query,
          maybeSingle: async () => result(),
          single: async () => result(),
          then: (resolve: (value: any) => unknown, reject: (reason: unknown) => unknown) =>
            Promise.resolve(result()).then(resolve, reject),
        };
        return query;
      },
      rpc: async () => ({ data: null, error: null }),
    },
  }),
}));

vi.mock("@/lib/permissions", () => ({
  hasPermission: async (_ctx: unknown, permission: string) => {
    const defaults: Record<string, string[]> = {
      owner: ["documents.export", "documents.print", "email.send", "billing.view", "sales.view"],
      accountant: ["documents.export", "email.send", "billing.view"],
      sales: ["documents.export", "email.send", "sales.view", "billing.view"],
      cashier: ["billing.view"],
      viewer: [],
    };
    return fixture.permissionOverrides[permission] ?? defaults[fixture.role]?.includes(permission) ?? false;
  },
  assertPermission: async (_ctx: unknown, permission: string): Promise<void> => {
    const defaults: Record<string, string[]> = {
      owner: ["documents.export", "documents.print", "email.send", "billing.view", "sales.view"],
      accountant: ["documents.export", "email.send", "billing.view"],
      sales: ["documents.export", "email.send", "sales.view", "billing.view"],
      cashier: ["billing.view"],
      viewer: [],
    };
    const allowed = fixture.permissionOverrides[permission] ?? defaults[fixture.role]?.includes(permission) ?? false;
    if (!allowed) throw new Error("Action non autorisée pour ce rôle.");
  },
  requirePermission: async (): Promise<void> => undefined,
}));

vi.mock("@/lib/pdf/document", () => ({
  renderPdf: async () => Buffer.from("%PDF-1.7\\nMAGNISA QA PDF\\n%%EOF", "latin1"),
}));

vi.mock("@react-pdf/renderer", () => ({
  Document: "Document", Page: "Page", Text: "Text", View: "View", Image: "Image",
  StyleSheet: { create: (styles: unknown) => styles },
  renderToBuffer: async () => Buffer.from("%PDF-1.7\\nMAGNISA QA PDF\\n%%EOF", "latin1"),
}));

vi.mock("@/lib/storage/organization-logo", () => ({
  resolveOrganizationLogoUrl: async () => null,
}));

vi.mock("@/lib/pdf/payslip", () => ({
  renderPayslipPdf: async () => Buffer.from("%PDF-1.7\\nMAGNISA QA PDF\\n%%EOF", "latin1"),
}));

vi.mock("@/lib/payroll/payslip-document", () => ({
  loadPayslip: async () => ({
    ctx: {
      organizationId: fixture.organizationId,
      role: fixture.role,
      user: { id: "member-a" },
      supabase: { from: () => { const query: any = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: null }) }; return query; } },
    },
    slip: { status: "validated" },
    data: { number: "QA-BPA" },
    email: "employee@example.test",
  }),
}));

import { GET as commercialPdf } from "./[type]/[id]/pdf/route";
import { POST as commercialEmail } from "./[type]/[id]/email/route";
import { GET as payslipPdf } from "../payroll/payslips/[id]/pdf/route";
import { GET as reportPdf } from "../reports/summary/pdf/route";

describe("Protection et livraison des exports documentaires", () => {
  beforeEach(() => {
    fixture.role = "viewer";
    fixture.calls = [];
    fixture.queryError = null;
    fixture.queryErrorTable = null;
    fixture.documentData = null;
    fixture.lineData = [];
    fixture.permissionOverrides = {};
    fixture.permissionChecks = [];
  });

  it("refuse le PDF commercial pour un rôle lecteur", async () => {
    const response = await commercialPdf(new Request("https://magnisa.test"), {
      params: Promise.resolve({ type: "invoice", id: "invoice-a" }),
    });
    expect(response.status).toBe(403);
    expect(fixture.calls).toEqual([]);
  });

  it("refuse l'envoi e-mail commercial pour un rôle lecteur", async () => {
    const request = new Request("https://magnisa.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to: "client@example.test", subject: "Facture", body: "Bonjour" }),
    });
    const response = await commercialEmail(request as any, {
      params: Promise.resolve({ type: "invoice", id: "invoice-a" }),
    });
    expect(response.status).toBe(403);
    expect(fixture.calls).toEqual([]);
  });

  it("refuse le PDF de paie pour un rôle lecteur", async () => {
    const response = await payslipPdf(new Request("https://magnisa.test"), {
      params: Promise.resolve({ id: "payslip-a" }),
    });
    expect(response.status).toBe(403);
  });

  it("télécharge un bulletin en pièce jointe avec la permission documents.export", async () => {
    fixture.role = "owner";
    const response = await payslipPdf(new Request("https://magnisa.test/payroll/payslips/payslip-a/pdf?download=1"), {
      params: Promise.resolve({ id: "payslip-a" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("content-type")).toBe("application/pdf");
  });

  it("imprime un bulletin en ligne avec documents.print sans exiger documents.export", async () => {
    fixture.role = "owner";
    const response = await payslipPdf(new Request("https://magnisa.test/payroll/payslips/payslip-a/pdf?print=1"), {
      params: Promise.resolve({ id: "payslip-a" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("inline");
  });

  it("refuse le PDF de rapport pour un rôle lecteur", async () => {
    const response = await reportPdf(new Request("https://magnisa.test"));
    expect(response.status).toBe(403);
    expect(fixture.calls).toEqual([]);
  });

  it("télécharge le rapport en pièce jointe avec les droits d'export", async () => {
    fixture.role = "owner";
    fixture.permissionOverrides["reports.export"] = true;
    const response = await reportPdf(new Request("https://magnisa.test/reports/summary/pdf?download=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("content-type")).toBe("application/pdf");
  });

  it("imprime le rapport en ligne avec documents.print", async () => {
    fixture.role = "owner";
    fixture.permissionOverrides["reports.export"] = true;
    const response = await reportPdf(new Request("https://magnisa.test/reports/summary/pdf?print=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("inline");
  });

  it("ne révèle pas une facture appartenant à une autre organisation", async () => {
    fixture.role = "accountant";
    const response = await commercialPdf(new Request("https://magnisa.test"), {
      params: Promise.resolve({ type: "invoice", id: "foreign-invoice" }),
    });
    expect(response.status).toBe(404);
    expect(fixture.calls).toContain("invoices");
  });

  it("rejette un type de document commercial inconnu avant tout accès aux données", async () => {
    const response = await commercialPdf(new Request("https://magnisa.test"), {
      params: Promise.resolve({ type: "payslip", id: "document-a" }),
    });
    expect(response.status).toBe(400);
    expect(fixture.calls).toEqual([]);
  });

  it("renvoie une erreur serveur plutôt qu'un PDF incomplet si la lecture échoue", async () => {
    fixture.role = "accountant";
    fixture.queryError = new Error("database unavailable");
    fixture.queryErrorTable = "invoices";
    const response = await commercialPdf(new Request("https://magnisa.test"), {
      params: Promise.resolve({ type: "invoice", id: "invoice-a" }),
    });
    expect(response.status).toBe(500);
    const errorBody = await response.text();
    expect(errorBody).toContain("Impossible de charger toutes les données nécessaires au document.");
    expect(errorBody).not.toContain("database unavailable");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("refuse l'impression sans permission documents.print, même si l'export est autorisé", async () => {
    fixture.role = "cashier";
    fixture.permissionOverrides = {
      "documents.print": false,
    };
    const response = await commercialPdf(new Request("https://magnisa.test/documents?print=1"), {
      params: Promise.resolve({ type: "quote", id: "quote-a" }),
    });
    expect(response.status).toBe(403);
    expect(fixture.permissionChecks).toContain("documents.print");
    expect(fixture.permissionChecks).not.toContain("documents.export");
    expect(fixture.calls).not.toContain("quotes");
  });

  it("autorise l'impression avec documents.print sans accorder le téléchargement", async () => {
    fixture.role = "owner";
    fixture.permissionOverrides = { "documents.export": false };
    fixture.documentData = {
      id: "quote-a", number: "DEV-PRINT-001", status: "draft",
      issue_date: "2026-12-05", valid_until: "2026-12-20",
      subtotal: 1000, discount_total: 0, tax_total: 0, total: 1000,
      customers: { name: "Client QA" },
    };
    const response = await commercialPdf(new Request("https://magnisa.test/documents?print=1"), {
      params: Promise.resolve({ type: "quote", id: "quote-a" }),
    });
    expect(response.status).toBe(200);
    expect(fixture.permissionChecks).toContain("documents.print");
    expect(fixture.permissionChecks).not.toContain("documents.export");
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain("inline");
  });

  it("sert un PDF inline avec un type MIME et une longueur explicites", async () => {
    fixture.role = "accountant";
    fixture.documentData = {
      id: "invoice-a", number: "FAC-TEST-001", status: "draft",
      issue_date: "2026-12-05", due_date: "2026-12-20",
      subtotal: 1000, discount_total: 0, tax_total: 0, total: 1000,
      customers: { name: "Client QA" },
    };
    const response = await commercialPdf(new Request("https://magnisa.test"), {
      params: Promise.resolve({ type: "invoice", id: "invoice-a" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain("inline");
    expect(response.headers.get("content-disposition")).toContain("FAC-TEST-001.pdf");
    expect(response.headers.get("content-length")).toBeTruthy();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("sert le téléchargement en pièce jointe avec un nom de fichier sûr", async () => {
    fixture.role = "accountant";
    fixture.documentData = {
      id: "invoice-a", number: "FAC/TEST 002", status: "draft",
      issue_date: "2026-12-05", due_date: "2026-12-20",
      subtotal: 1000, discount_total: 0, tax_total: 0, total: 1000,
      customers: { name: "Client QA" },
    };
    const response = await commercialPdf(new Request("https://magnisa.test/documents?download=1"), {
      params: Promise.resolve({ type: "invoice", id: "invoice-a" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("content-disposition")).toContain("FAC-TEST-002.pdf");
    expect(response.headers.get("content-type")).toBe("application/pdf");
  });
});
