import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { requireOrganization } from "@/lib/current-org";

type OrganizationContext = Awaited<ReturnType<typeof requireOrganization>>;

export async function GoodsReceiptsPanel({ ctx, canExportDocument, canPrintDocument }: {
  ctx: OrganizationContext;
  canExportDocument: boolean;
  canPrintDocument: boolean;
}) {
  const { data, error } = await ctx.supabase.from("goods_receipts")
    .select("id,receipt_number,status,received_at,supplier_delivery_reference,purchase_orders(number,suppliers(name)),goods_receipt_lines(id,quantity_received,unit_cost,purchase_order_lines(description,unit,catalog_items(name)))")
    .eq("organization_id", ctx.organizationId).order("received_at", { ascending: false });
  if (error) throw new Error("Impossible de charger les bons de réception : " + error.message);
  const receipts = (data ?? []) as any[];
  if (!receipts.length) return <EmptyState title="Aucun bon de réception" description="Les bons apparaîtront ici après la validation d'une réception de commande fournisseur." />;
  return (
    <div className="tableWrap">
      <table>
        <thead><tr><th>Bon de réception</th><th>Commande</th><th>Fournisseur</th><th>Date</th><th>Référence livraison</th><th>Articles reçus</th><th>Document</th></tr></thead>
        <tbody>{receipts.map((receipt) => {
          const order = Array.isArray(receipt.purchase_orders) ? receipt.purchase_orders[0] : receipt.purchase_orders;
          const supplier = Array.isArray(order?.suppliers) ? order.suppliers[0] : order?.suppliers;
          return (
            <tr key={receipt.id}>
              <td><strong>{receipt.receipt_number}</strong><div className="muted">{receipt.status === "posted" ? "Validé" : "Brouillon"}</div></td>
              <td>{order?.number || "—"}</td>
              <td>{supplier?.name || "—"}</td>
              <td>{new Date(receipt.received_at).toLocaleString("fr-FR")}</td>
              <td>{receipt.supplier_delivery_reference || "—"}</td>
              <td><div className="stack">{(receipt.goods_receipt_lines || []).map((line: any) => {
                const purchaseLine = Array.isArray(line.purchase_order_lines) ? line.purchase_order_lines[0] : line.purchase_order_lines;
                const item = Array.isArray(purchaseLine?.catalog_items) ? purchaseLine.catalog_items[0] : purchaseLine?.catalog_items;
                return <div key={line.id}>{item?.name || purchaseLine?.description || "Article"} · {Number(line.quantity_received).toLocaleString("fr-FR")} {purchaseLine?.unit || ""}</div>;
              })}</div></td>
              <td>{receipt.status === "posted" ? <div className="stack">{canExportDocument && <Link className="button small" href={`/api/goods-receipts/${receipt.id}/pdf`}>Aperçu PDF</Link>}{canExportDocument && <Link className="button small" href={`/api/goods-receipts/${receipt.id}/pdf?download=1`}>Télécharger</Link>}{canPrintDocument && <Link className="button small" href={`/api/goods-receipts/${receipt.id}/pdf?print=1`} target="_blank">Imprimer</Link>}</div> : <span className="muted">En attente de validation</span>}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
