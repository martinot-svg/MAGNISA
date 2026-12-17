import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("CRM independent progressive panels", () => {
  it("renders the client creation form before loading the client directory", () => {
    const source = readFileSync("src/app/(app)/clients/page.tsx", "utf8");
    const workspace = source.slice(source.indexOf("async function ClientsWorkspace"), source.indexOf("async function ClientsDirectoryPanel"));
    const directory = source.slice(source.indexOf("async function ClientsDirectoryPanel"));
    expect(workspace).toContain("<Suspense");
    expect(workspace).toContain("<ClientsDirectoryPanel");
    expect(workspace).toContain("action={createCustomer}");
    expect(workspace).not.toContain('.from("customers")');
    expect(directory).toContain('.from("customers")');
    expect(directory).toContain('.eq("organization_id", organizationId)');
  });

  it("renders supplier creation independently from invoice and reconciliation reads", () => {
    const source = readFileSync("src/app/(app)/fournisseurs/page.tsx", "utf8");
    const workspace = source.slice(source.indexOf("async function SuppliersWorkspace"), source.indexOf("async function SupplierInvoicesPanel"));
    const invoices = source.slice(source.indexOf("async function SupplierInvoicesPanel"));
    const invoiceCreate = source.slice(source.indexOf("async function SupplierInvoiceCreatePanel"), source.indexOf("async function SupplierInvoicesPanel"));
    expect(workspace).toContain("action={createSupplier}");
    expect(workspace).toContain("<Suspense");
    expect(workspace).toContain("<SupplierInvoiceCreatePanel");
    expect(workspace).toContain("<SupplierInvoicesPanel");
    expect(workspace).not.toContain('.from("supplier_invoices")');
    expect(invoiceCreate).toContain("action={createSupplierInvoice}");
    expect(invoiceCreate).toContain('.from("suppliers")');
    expect(invoiceCreate).not.toContain('.from("supplier_invoices")');
    expect(invoices).toContain('.from("supplier_invoices")');
    expect(invoices).toContain('.eq("organization_id",organizationId)');
    expect(invoices).not.toContain("action={createSupplierInvoice}");
    expect(invoices).toContain("action={reconcileSupplierInvoice}");
  });
});
