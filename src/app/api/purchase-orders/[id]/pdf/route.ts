import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";
import { renderPurchaseOrderPdf } from "@/lib/pdf/purchase-order";
import { pdfHttpResponse } from "@/lib/pdf/http-response";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const ctx = await requireOrganization();
  const url = new URL(request.url);
  const printRequested = url.searchParams.get("print") === "1";
  const action = printRequested ? "documents.print" : "documents.export";
  const [businessAllowed, documentAllowed] = await Promise.all([
    hasPermission(ctx, "inventory.view"),
    canDocumentAction(ctx, action, "purchase_order"),
  ]);
  if (!businessAllowed || !documentAllowed) return new NextResponse("Accès interdit.", { status: 403 });

  const { supabase, organizationId } = ctx;
  const [orderResult, organizationResult, settingsResult] = await Promise.all([
    supabase.from("purchase_orders")
      .select("id,number,status,order_date,expected_date,currency,subtotal,tax_total,total,notes,suppliers(name,address,email,phone),purchase_order_lines(description,purchase_purpose,quantity_ordered,quantity_received,unit,unit_price,discount_amount,additional_cost_amount,tax_rate,line_total,item_id,catalog_items(name,sku),beneficiary_customer_id,customers(name))")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    supabase.from("organizations").select("name,currency").eq("id", organizationId).single(),
    supabase.from("company_settings_member_view")
      .select("trade_name,legal_name,document_theme,logo_url,logo_storage_path,logo_inverse_storage_path")
      .eq("organization_id", organizationId).maybeSingle(),
  ]);
  if (orderResult.error || organizationResult.error || settingsResult.error) {
    console.error("Purchase order PDF data loading failed", {
      order: orderResult.error?.message,
      organization: organizationResult.error?.message,
      settings: settingsResult.error?.message,
    });
    return new NextResponse("Impossible de charger les données du bon de commande.", {
      status: 500, headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (!orderResult.data || !organizationResult.data) return new NextResponse("Commande fournisseur introuvable.", { status: 404 });

  try {
    const settings = settingsResult.data;
    const logoUrl = await resolveOrganizationLogoUrl(supabase, settings || {});
    const order = orderResult.data as any;
    const lines = (order.purchase_order_lines || []).map((line: any) => ({
      ...line,
      description: line.description || line.catalog_items?.name || "Article",
      sku: line.catalog_items?.sku || null,
      beneficiary_name: Array.isArray(line.customers) ? line.customers[0]?.name : line.customers?.name,
    }));
    const buffer = await renderPurchaseOrderPdf({
      company: settings?.trade_name || settings?.legal_name || organizationResult.data.name || "Entreprise",
      currency: order.currency || organizationResult.data.currency || "MGA",
      logoUrl,
      theme: settings?.document_theme,
      supplier: Array.isArray(order.suppliers) ? order.suppliers[0] : order.suppliers || { name: "Fournisseur non renseigné" },
      order: { ...order, lines },
    });
    const download = !printRequested && url.searchParams.get("download") === "1";
    return pdfHttpResponse(buffer, `bon-commande-${order.number}`, download ? "attachment" : "inline");
  } catch (error) {
    console.error("Purchase order PDF rendering failed", error);
    return new NextResponse("La génération du bon de commande PDF a échoué.", {
      status: 500, headers: { "Cache-Control": "private, no-store" },
    });
  }
}
