import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";
import { canDocumentAction } from "@/lib/document-permissions";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";
import { renderGoodsReceiptPdf } from "@/lib/pdf/goods-receipt";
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
    canDocumentAction(ctx, action, "goods_receipt"),
  ]);
  if (!businessAllowed || !documentAllowed) return new NextResponse("Accès interdit.", { status: 403 });

  const { supabase, organizationId } = ctx;
  const [receiptResult, organizationResult, settingsResult] = await Promise.all([
    supabase.from("goods_receipts")
      .select("id,receipt_number,status,received_at,supplier_delivery_reference,notes,purchase_orders(number,suppliers(name,address,email,phone)),goods_receipt_lines(id,quantity_received,unit_cost,stock_location_id,stock_locations(code,name),purchase_order_lines(description,unit,catalog_items(name,sku)))")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle(),
    supabase.from("organizations").select("name,currency").eq("id", organizationId).single(),
    supabase.from("company_settings_member_view")
      .select("trade_name,legal_name,document_theme,logo_url,logo_storage_path,logo_inverse_storage_path")
      .eq("organization_id", organizationId).maybeSingle(),
  ]);
  if (receiptResult.error || organizationResult.error || settingsResult.error) {
    console.error("Goods receipt PDF data loading failed", {
      receipt: receiptResult.error?.message,
      organization: organizationResult.error?.message,
      settings: settingsResult.error?.message,
    });
    return new NextResponse("Impossible de charger les données du bon de réception.", {
      status: 500, headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (!receiptResult.data || !organizationResult.data) return new NextResponse("Bon de réception introuvable.", { status: 404 });
  if (receiptResult.data.status !== "posted") {
    return new NextResponse("Seule une réception validée peut produire un bon de réception officiel.", {
      status: 409, headers: { "Cache-Control": "private, no-store" },
    });
  }

  try {
    const settings = settingsResult.data;
    const logoUrl = await resolveOrganizationLogoUrl(supabase, settings || {});
    const receipt = receiptResult.data as any;
    const order = Array.isArray(receipt.purchase_orders) ? receipt.purchase_orders[0] : receipt.purchase_orders;
    const supplier = Array.isArray(order?.suppliers) ? order.suppliers[0] : order?.suppliers;
    const lines = (receipt.goods_receipt_lines || []).map((line: any) => {
      const purchaseLine = Array.isArray(line.purchase_order_lines) ? line.purchase_order_lines[0] : line.purchase_order_lines;
      const item = Array.isArray(purchaseLine?.catalog_items) ? purchaseLine.catalog_items[0] : purchaseLine?.catalog_items;
      const location = Array.isArray(line.stock_locations) ? line.stock_locations[0] : line.stock_locations;
      return {
        description: purchaseLine?.description || item?.name || "Article",
        sku: item?.sku || null,
        quantity_received: Number(line.quantity_received || 0),
        unit: purchaseLine?.unit || "unité",
        unit_cost: Number(line.unit_cost || 0),
        location: location ? [location.code, location.name].filter(Boolean).join(" · ") : null,
      };
    });
    if (!lines.length) return new NextResponse("Le bon de réception ne contient aucune ligne.", { status: 422 });
    const buffer = await renderGoodsReceiptPdf({
      company: settings?.trade_name || settings?.legal_name || organizationResult.data.name || "Entreprise",
      currency: organizationResult.data.currency || "MGA",
      logoUrl,
      theme: settings?.document_theme,
      supplier: supplier || { name: "Fournisseur non renseigné" },
      orderNumber: order?.number || "Non renseigné",
      receipt: { ...receipt, lines },
    });
    const download = !printRequested && url.searchParams.get("download") === "1";
    return pdfHttpResponse(buffer, `bon-reception-${receipt.receipt_number}`, download ? "attachment" : "inline");
  } catch (error) {
    console.error("Goods receipt PDF rendering failed", error);
    return new NextResponse("La génération du bon de réception PDF a échoué.", {
      status: 500, headers: { "Cache-Control": "private, no-store" },
    });
  }
}
