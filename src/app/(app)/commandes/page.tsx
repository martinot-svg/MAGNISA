import { DisplayAmount } from "@/components/currency-display-context";
import { requirePermission, hasPermission } from "@/lib/permissions";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { requireOrganization } from "@/lib/current-org";
import { money } from "@/lib/money";
import { EmptyState } from "@/components/empty-state";
import { cancelOrderAction, createRecurringServiceContractAction, quoteToOrderAction } from "@/server/actions/commercial";
import Link from "next/link";
import { FormDialog } from "@/components/form-dialog";
import { randomUUID } from "node:crypto";
import { addCatalogItemToOrderAction, reserveStockAction, postSalesDeliveryAction } from "@/server/actions/stock-operations";

async function OrdersWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "sales.view");
  const canManage = await hasPermission(ctx, "orders.manage");
  const { supabase, organizationId } = ctx;
  const [{ data: org }, { data: quotes = [] }, { data: orders = [] }, { data: recurringLines = [] }, { data: stockItems = [] }, { data: stockLocations = [] }, { data: stockReservations = [] }, { data: pricingRows, error: pricingError }] = await Promise.all([
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("quotes").select("id,number,total,status,customers(name)").eq("organization_id", organizationId).eq("status", "accepted").order("created_at", { ascending: false }),
    supabase.from("orders").select("*,customers(name),invoices(id,number,status),order_lines(id,service_id,item_id,line_kind,delivered_quantity,description,quantity,unit,unit_price,tax_rate,sort_order,services(name,service_type,recurrence_frequency,custom_interval_days))").eq("organization_id", organizationId).order("created_at", { ascending: false }),
    supabase.from("recurring_service_contracts").select("order_line_id,status").eq("organization_id", organizationId).in("status", ["active", "suspended"]),
    supabase.from("catalog_items").select("id,sku,name,base_unit,tracking_mode,default_sale_price,default_tax_rate").eq("organization_id",organizationId).eq("is_active",true).eq("tracking_mode","quantity").order("name"),
    supabase.from("stock_locations").select("id,code,name").eq("organization_id",organizationId).eq("is_active",true).order("name"),
    supabase.from("stock_reservations").select("id,order_id,order_line_id,item_id,stock_location_id,quantity_reserved,quantity_fulfilled,quantity_released,status").eq("organization_id",organizationId).in("status",["active","partially_fulfilled"]),
    supabase.rpc("get_commercial_pricing_settings",{p_org:organizationId}),
  ]);
  const pricing=Array.isArray(pricingRows)?pricingRows[0]:pricingRows;
  const priceEntryMode=!pricingError&&(pricing?.price_entry_mode==="ht"||pricing?.price_entry_mode==="ttc")?pricing.price_entry_mode:null;
  const c = org?.currency || "MGA";
  const quoteRows = quotes ?? [];
  const orderRows = orders ?? [];
  const recurringLineRows = recurringLines ?? [];
  const stockItemRows = stockItems ?? [];
  const stockLocationRows = stockLocations ?? [];
  const stockReservationRows = stockReservations ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Antananarivo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const billingDay = Math.min(28, Number(today.slice(8, 10)));
  const activeRecurringLines = new Set(recurringLineRows.map((r: any) => r.order_line_id));
  const stockLocationMap = new Map((stockLocationRows as any[]).map((location:any)=>[location.id,location]));
  return <>
    <div className="pageHead"><div><p className="eyebrow">Engagement commercial</p><h1>Commandes</h1><p>Une commande conserve le lien entre le devis accepté, l'exécution de la prestation et la facture.</p></div><Link className="button" href="/prestations-recurrentes">Prestations récurrentes</Link></div>
    {quoteRows.length > 0 && <div className="card"><h2>Devis acceptés à transformer</h2><div className="tableWrap"><table><thead><tr><th>Devis</th><th>Client</th><th>Total</th><th></th></tr></thead><tbody>{quoteRows.map((q: any) => <tr key={q.id}><td>{q.number}</td><td>{q.customers?.name}</td><td>{<DisplayAmount amount={Number(q.total)} sourceCurrency={c} />}</td><td className="right"><FormDialog title="Convertir le devis en commande" buttonLabel="Créer la commande"><form action={quoteToOrderAction}><input type="hidden" name="quote_id" value={q.id}/><button className="button primary">Créer la commande</button></form></FormDialog></td></tr>)}</tbody></table></div></div>}
    <div className="section">{orderRows.length === 0 ? <EmptyState title="Aucune commande" description="Accepte un devis puis transforme-le en commande sans ressaisir les lignes."/> : <div className="tableWrap"><table><thead><tr><th>Commande</th><th>Client</th><th>Date</th><th>Statut</th><th>Total</th><th>Actions</th></tr></thead><tbody>{orderRows.map((o: any) => {
      const activeInvoice = o.invoices?.find((i: any) => i.status !== "cancelled");
      const cancellable = ["draft", "confirmed", "in_progress"].includes(o.status);
      const lines = (o.order_lines || []).filter((l: any) => l.service_id && !activeRecurringLines.has(l.id) && (Array.isArray(l.services) ? l.services[0]?.service_type : l.services?.service_type) === "recurring").sort((a: any, b: any) => a.sort_order - b.sort_order);
      const hasRecurring = (o.order_lines || []).some((l: any) => activeRecurringLines.has(l.id));
      const canConfigureRecurring = canManage && ["confirmed", "in_progress", "completed"].includes(o.status) && lines.length > 0;
      return <tr key={o.id}>
        <td><b>{o.number}</b></td><td>{o.customers?.name}</td><td>{o.order_date}</td><td><span className="badge">{o.status}</span></td><td>{<DisplayAmount amount={Number(o.total)} sourceCurrency={c} />}</td>
        <td><div className="actions">
          {canManage && ["confirmed","in_progress"].includes(o.status) && <details><summary className="button">Ajouter un article</summary><FormDialog title="Ajouter un article à la commande" buttonLabel="Ajouter à la commande"><form action={addCatalogItemToOrderAction} className="form" style={{minWidth:280,marginTop:12}}><input type="hidden" name="order_id" value={o.id}/><div className="field"><label>Article du catalogue</label><select name="item_id" required defaultValue=""><option value="" disabled>Choisir un article</option>{(stockItemRows as any[]).map((item:any)=><option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}</select></div><div className="grid2"><div className="field"><label>Quantité</label><input name="quantity" type="number" min="0.0001" step="0.0001" defaultValue="1" required/></div><div className="field"><label>Prix unitaire {priceEntryMode?.toUpperCase()||"—"}</label><input name="unit_price" type="number" min="0" step="0.01" required/></div></div><div className="grid2"><div className="field"><label>Taxe (%)</label><input name="tax_rate" type="number" min="0" max="100" step="0.01" defaultValue="0" required/></div><div className="field"><label>Remise (%)</label><input name="discount_pct" type="number" min="0" max="100" step="0.01" defaultValue="0" required/></div></div>{!priceEntryMode&&<p className="error">Configure d’abord le mode de saisie HT/TTC dans les <Link href="/parametres">paramètres de l’entreprise</Link>.</p>}<button className="button primary" disabled={!priceEntryMode}>Ajouter à la commande</button></form></FormDialog></details>}
          {o.order_lines?.some((l:any)=>l.item_id) && <details><summary className="button">Stock & livraisons</summary><div className="stack" style={{minWidth:320,marginTop:12}}>{o.order_lines.filter((l:any)=>l.item_id).map((l:any)=>{const reservations=(stockReservationRows as any[]).filter((r:any)=>r.order_line_id===l.id);const delivered=Number(l.delivered_quantity||0);const remaining=Math.max(0,Number(l.quantity)-delivered);return <div className="card" key={l.id}><strong>{l.description}</strong><p className="muted">Commandé {l.quantity} · Livré {delivered} · Restant {remaining}</p>{canManage&&remaining>0&&<FormDialog title="Réserver le stock" buttonLabel="Réserver" buttonClassName="button small"><form action={reserveStockAction} className="form"><input type="hidden" name="order_id" value={o.id}/><input type="hidden" name="order_line_id" value={l.id}/><input type="hidden" name="item_id" value={l.item_id}/><input type="hidden" name="request_key" value={randomUUID()}/><div className="field"><label>Emplacement à réserver</label><select name="stock_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(stockLocations as any[]).map((loc:any)=><option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>)}</select></div><div className="field"><label>Quantité à réserver</label><input name="quantity" type="number" min="0.0001" max={remaining} step="0.0001" defaultValue={remaining} required/></div><button className="button small">Réserver</button></form></FormDialog>}{canManage&&remaining>0&&stockLocationRows.length>0&&<FormDialog title="Enregistrer une livraison client" buttonLabel="Enregistrer livraison" buttonClassName="button primary small"><form action={postSalesDeliveryAction} className="form"><input type="hidden" name="order_id" value={o.id}/><input type="hidden" name="order_line_id" value={l.id}/><input type="hidden" name="item_id" value={l.item_id}/><input type="hidden" name="request_key" value={randomUUID()}/><div className="field"><label>Emplacement de sortie</label><select name="stock_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(stockLocations as any[]).map((loc:any)=><option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>)}</select></div><div className="field"><label>Réservation (facultatif)</label><select name="reservation_id" defaultValue=""><option value="">Stock non réservé</option>{reservations.map((r:any)=><option key={r.id} value={r.id}>{stockLocationMap.get(r.stock_location_id)?.name||"Emplacement"} · reste {Number(r.quantity_reserved)-Number(r.quantity_fulfilled)-Number(r.quantity_released)}</option>)}</select></div><div className="field"><label>Quantité livrée maintenant</label><input name="quantity" type="number" min="0.0001" max={remaining} step="0.0001" defaultValue={remaining} required/></div> <div className="field"><label>Référence du bon de livraison</label><input name="delivery_reference" maxLength={160}/></div><button className="button primary small">Enregistrer livraison</button></form></FormDialog>}</div>})}</div></details>}
          {hasRecurring ? <Link className="button" href="/factures?filtre=draft">Voir les brouillons</Link> : activeInvoice ? <Link className="button" href={`/factures/${activeInvoice.id}`}>Voir la facture</Link> : cancellable && <Link className="button" href={`/factures/nouvelle?orderId=${o.id}`}>Facture</Link>}
          {cancellable && canManage && <FormDialog title="Annuler une commande" buttonLabel="Annuler" buttonClassName="button"><form action={cancelOrderAction}><input type="hidden" name="order_id" value={o.id}/><input name="reason" placeholder="Motif d'annulation" minLength={3} required/><button className="button">Annuler</button></form></FormDialog>}
          {canConfigureRecurring && <details><summary className="button">Configurer la récurrence</summary><FormDialog title="Créer une prestation récurrente" buttonLabel="Créer la prestation récurrente"><form action={createRecurringServiceContractAction} className="form" style={{minWidth:280,marginTop:12}}>
            <input type="hidden" name="order_id" value={o.id}/>
            <div className="field"><label>Ligne de commande</label><select name="order_line_id" required defaultValue=""><option value="" disabled>Choisir une prestation récurrente</option>{lines.map((l: any) => { const service = Array.isArray(l.services) ? l.services[0] : l.services; const frequency: Record<string, string> = { daily: "Quotidienne", weekly: "Hebdomadaire", monthly: "Mensuelle", quarterly: "Trimestrielle", semiannual: "Semestrielle", annual: "Annuelle", custom: `Tous les ${service?.custom_interval_days || 30} jours` }; return <option key={l.id} value={l.id}>{l.description} - {frequency[service?.recurrence_frequency] || "Récurrence"} - {<DisplayAmount amount={Number(l.unit_price) * Number(l.quantity) * (1 + Number(l.tax_rate) / 100)} sourceCurrency={c} />}</option>; })}</select><small>Le type et la fréquence sont repris automatiquement du catalogue Services.</small></div>
            <div className="field"><label>Date de début</label><input type="date" name="start_date" defaultValue={today} required/></div>
            <div className="field"><label>Date de fin (facultative)</label><input type="date" name="end_date" min={today}/></div>
            <div className="field"><label>Jour de facturation (1 à 28)</label><input type="number" name="billing_day" min="1" max="28" defaultValue={billingDay} required/></div>
            <button className="button primary">Créer la prestation récurrente</button>
          </form></FormDialog></details>}
        </div></td>
      </tr>;
    })}</tbody></table></div>}</div>
  </>;
}


export default function OrdersPage(props: any) { return <ProgressiveModuleBoundary title="Commandes" description="Chargement progressif de l’espace Commandes."><OrdersWorkspace {...props} /></ProgressiveModuleBoundary>; }
