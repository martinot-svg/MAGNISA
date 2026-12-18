import { Suspense } from "react";
import { randomUUID } from "node:crypto";
import { CriticalPanelSkeleton, HistoricalStockPanel } from "@/components/critical-progressive-panels";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission,hasPermission } from "@/lib/permissions";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { postStockTransferAction,releaseStockReservationAction,processStockAccountingEventAction,postCustomerStockReturnAction,postSupplierStockReturnAction,postStockAdjustmentAction,releaseStockFromQuarantineAction,cancelStockTransferAction,cancelSalesDeliveryAction,postInternalStockIssueAction } from "@/server/actions/stock-operations";

type StockSearchParams = { [key: string]: string | undefined; asOf?: string; balance_page?: string; reservation_page?: string; movement_page?: string; delivery_page?: string; receipt_page?: string; return_page?: string; transfer_page?: string; adjustment_page?: string; accounting_event_page?: string };
function stockPageHref(params: StockSearchParams, key: string, value: number) {
 const next = new URLSearchParams();
 for (const [name, current] of Object.entries(params)) if (current) next.set(name, current);
 next.set(key, String(value));
 return "/mouvements-stock?" + next.toString();
}
function StockPagination({params,pageKey,page,count,pageSize=50}:{params:StockSearchParams;pageKey:string;page:number;count:number|null;pageSize?:number}) {
 const totalPages=Math.max(1,Math.ceil((count??0)/pageSize));
 return <nav className="actions" aria-label="Pagination">
  <span className="muted">Page {page} / {totalPages} · {count??0} éléments</span>
  {page>1&&<a className="button small" href={stockPageHref(params,pageKey,page-1)}>Précédent</a>}
  {page<totalPages&&<a className="button small" href={stockPageHref(params,pageKey,page+1)}>Suivant</a>}
 </nav>;
}
async function StockOperationsPageWorkspace({searchParams}:{searchParams:Promise<StockSearchParams>}) {
 const params=await searchParams;
 const page=(key:string)=>{const n=Number(params[key as keyof typeof params]??"1");return Number.isSafeInteger(n)&&n>=1?Math.min(n,100000):1;};
 const pageSize=50;
 const balancePage=page("balance_page"),reservationPage=page("reservation_page"),movementPage=page("movement_page");
 const ctx=await requireOrganization();
 await requirePermission(ctx,"inventory.view");
 const canManage=await hasPermission(ctx,"inventory.manage");
 const canManageOrders=await hasPermission(ctx,"orders.manage");
 const canPostAccounting=await hasPermission(ctx,"accounting.manage");
 const {supabase,organizationId}=ctx;
 const [balanceResult,itemsResult,locationsResult,reservationResult,movementResult]=await Promise.all([
  supabase.from("stock_available").select("item_id,stock_location_id,stock_bucket,quantity_on_hand,quantity_reserved,quantity_available",{count:"exact"}).eq("organization_id",organizationId).order("item_id").order("stock_location_id").order("stock_bucket").range((balancePage-1)*pageSize,balancePage*pageSize-1),
  supabase.from("catalog_items").select("id,sku,name,base_unit,tracking_mode,internal_expense_account_code").eq("organization_id",organizationId).eq("is_active",true).order("name"),
  supabase.from("stock_locations").select("id,code,name,location_kind").eq("organization_id",organizationId).eq("is_active",true).order("name"),
  supabase.from("stock_reservations").select("id,order_id,order_line_id,item_id,stock_location_id,quantity_reserved,quantity_fulfilled,quantity_released,status,created_at",{count:"exact"}).eq("organization_id",organizationId).in("status",["active","partially_fulfilled"]).order("created_at",{ascending:false}).order("id",{ascending:false}).range((reservationPage-1)*pageSize,reservationPage*pageSize-1),
  supabase.from("stock_movements").select("id,item_id,stock_location_id,stock_bucket,movement_kind,quantity_delta,unit_cost,currency,source_type,source_id,effective_at,created_by",{count:"exact"}).eq("organization_id",organizationId).order("effective_at",{ascending:false}).order("id",{ascending:false}).range((movementPage-1)*pageSize,movementPage*pageSize-1),
 ]);
 if(balanceResult.error||itemsResult.error||locationsResult.error||reservationResult.error||movementResult.error) throw new Error("Impossible de charger les données opérationnelles du stock.");
 const balances=balanceResult.data??[],items=itemsResult.data??[],locations=locationsResult.data??[],reservations=reservationResult.data??[],movements=movementResult.data??[];
 const itemMap=new Map((items as any[]).map(x=>[x.id,x]));
 const locMap=new Map((locations as any[]).map(x=>[x.id,x]));
  const asOf=params.asOf&&/^\d{4}-\d{2}-\d{2}$/.test(params.asOf)?params.asOf:null;
 const balanceRows=(balances as any[]).map(b=>({...b,item:itemMap.get(b.item_id),location:locMap.get(b.stock_location_id)}));
 return <>
  <div className="pageHead"><div><p className="eyebrow">Sous-grand livre opérationnel</p><h1>Mouvements & disponibilités</h1><p>Stock physique, réservations, livraisons et transferts enregistrés dans le registre persistant.</p></div></div>
  <Suspense fallback={<CriticalPanelSkeleton title="Reconstitution historique" />}>
   <HistoricalStockPanel ctx={ctx} asOf={asOf} items={items as any[]} locations={locations as any[]} />
  </Suspense>
  <section className="section">
   <div className="pageHead"><div><h2>Quantités par emplacement</h2><p>Disponible = physique − réservé. Les commandes fournisseurs ne sont pas du stock physique.</p></div></div>
   {!balanceRows.length?<EmptyState title="Aucun stock enregistré" description="Les quantités apparaîtront après la validation de réceptions ou d'autres mouvements physiques."/>:<div className="tableWrap"><table><thead><tr><th>Article</th><th>Destination</th><th>Emplacement</th><th className="right">Physique</th><th className="right">Réservé</th><th className="right">Disponible</th></tr></thead><tbody>{balanceRows.map((b:any)=><tr key={b.item_id+":"+b.stock_location_id+":"+b.stock_bucket}><td><strong>{b.item?.name||"Article archivé"}</strong><div className="muted">{b.item?.sku}</div></td><td>{b.stock_bucket==="resale"?"Revente":b.stock_bucket==="company_use"?"Usage interne":b.stock_bucket==="consumption"?"Consommation":"Quarantaine"}</td><td>{b.location?.code} · {b.location?.name}</td><td className="right">{Number(b.quantity_on_hand).toLocaleString("fr-FR")} {b.item?.base_unit}</td><td className="right">{Number(b.quantity_reserved).toLocaleString("fr-FR")}</td><td className="right"><strong>{Number(b.quantity_available).toLocaleString("fr-FR")}</strong></td></tr>)}</tbody></table></div>}
  </section>
<StockPagination params={params} pageKey="balance_page" page={balancePage} count={balanceResult.count} pageSize={pageSize}/>
  {canManage&&<section className="section card"><h2>Sortie pour usage interne / consommation</h2>
   <p className="muted">La sortie diminue le stock interne et débite le compte de charge PCG défini sur la fiche article. Le compte doit correspondre à celui de la facture fournisseur rapprochée.</p>
   <FormDialog title="Sortie pour usage interne / consommation" buttonLabel="Nouvelle sortie"><form action={postInternalStockIssueAction} className="form">
    <div className="grid2">
     <div className="field"><label>Article</label><select name="item_id" required defaultValue=""><option value="" disabled>Choisir</option>{(items as any[]).filter(i=>i.tracking_mode==="quantity"&&i.internal_expense_account_code).map(i=><option key={i.id} value={i.id}>{i.sku} · {i.name} · compte {i.internal_expense_account_code}</option>)}</select></div>
     <div className="field"><label>Destination du stock</label><select name="stock_bucket" required defaultValue="company_use"><option value="company_use">Usage interne</option><option value="consumption">Consommation</option></select></div>
     <div className="field"><label>Emplacement</label><select name="stock_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div>
     <div className="field"><label>Quantité sortie</label><input name="quantity" type="number" min="0.0001" step="0.0001" required/></div>
    </div>
    <div className="field"><label>Motif / service bénéficiaire</label><input name="reason" minLength={3} maxLength={500} required placeholder="Ex. Consommation du service administratif"/></div>
    <input type="hidden" name="request_key" value={randomUUID()}/><button className="button primary">Valider la sortie et comptabiliser</button>
   </form></FormDialog>
  </section>}
  {canManage&&<section className="section card"><h2>Transfert entre emplacements</h2><p className="muted">Le transfert génère deux mouvements compensés : sortie de l'emplacement source et entrée à destination. Le stock total de l'entreprise ne change pas.</p>
   <FormDialog title="Transfert entre emplacements" buttonLabel="Nouveau transfert"><form action={postStockTransferAction} className="form">
    <div className="grid2"><div className="field"><label>Destination du stock</label><select name="stock_bucket" required defaultValue="resale"><option value="resale">Marchandises destinées à la revente</option><option value="company_use">Équipements / biens d'usage interne</option><option value="consumption">Consommables</option><option value="quarantine">Quarantaine</option></select></div><div className="field"><label>Article</label><select name="item_id" required defaultValue=""><option value="" disabled>Choisir</option>{(items as any[]).filter(i=>i.tracking_mode==="quantity").map(i=><option key={i.id} value={i.id}>{i.sku} · {i.name}</option>)}</select></div><div className="field"><label>Quantité</label><input name="quantity" type="number" min="0.0001" step="0.0001" required/></div></div>
    <div className="grid2"><div className="field"><label>Depuis</label><select name="source_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div><div className="field"><label>Vers</label><select name="destination_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div></div>
    <div className="field"><label>Motif</label><input name="reason" minLength={3} maxLength={500} required placeholder="Ex. Réapprovisionnement du point de vente"/></div>
    <input type="hidden" name="request_key" value={randomUUID()}/><button className="button primary">Valider le transfert</button>
   </form></FormDialog>
  </section>}
  {canManage&&<section className="section card"><h2>Contrôle et libération de quarantaine</h2>
   <p className="muted">Après inspection, transfère les articles acceptés vers leur destination définitive. La sortie de quarantaine et l'entrée dans le nouveau compartiment sont enregistrées ensemble, au même coût moyen, sans modifier la valeur totale du stock.</p>
   <FormDialog title="Contrôle et libération de quarantaine" buttonLabel="Libérer de la quarantaine"><form action={releaseStockFromQuarantineAction} className="form">
    <div className="grid2"><div className="field"><label>Article contrôlé</label><select name="item_id" required defaultValue=""><option value="" disabled>Choisir</option>{(items as any[]).filter(i=>i.tracking_mode==="quantity").map(i=><option key={i.id} value={i.id}>{i.sku} · {i.name}</option>)}</select></div>
     <div className="field"><label>Quantité libérée</label><input name="quantity" type="number" min="0.0001" step="0.0001" required/></div>
     <div className="field"><label>Emplacement de quarantaine</label><select name="source_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div>
     <div className="field"><label>Emplacement de destination</label><select name="destination_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div>
     <div className="field"><label>Classement après contrôle</label><select name="destination_bucket" required defaultValue="resale"><option value="resale">Marchandise revendable</option><option value="company_use">Usage interne</option><option value="consumption">Consommable</option></select></div>
    </div>
    <div className="field"><label>Compte rendu d'inspection / motif</label><input name="reason" minLength={3} maxLength={500} required placeholder="Ex. Contrôle qualité conforme, emballage intact"/></div>
    <input type="hidden" name="request_key" value={randomUUID()}/><button className="button primary">Valider la libération</button>
   </form></FormDialog>
  </section>}
  <section className="section"><div className="pageHead"><div><h2>Réservations actives</h2><p>Une réservation immobilise du disponible mais ne diminue pas le stock physique.</p></div></div>
   {!reservations.length?<EmptyState title="Aucune réservation active" description="Les réservations clients s'afficheront ici."/>:<div className="tableWrap"><table><thead><tr><th>Commande</th><th>Article</th><th>Emplacement</th><th>Réservé</th><th>Livré</th><th>Restant réservé</th><th>Action</th></tr></thead><tbody>{(reservations as any[]).map(r=><tr key={r.id}><td>{r.order_id.slice(0,8)}</td><td>{itemMap.get(r.item_id)?.name||r.item_id}</td><td>{locMap.get(r.stock_location_id)?.name||r.stock_location_id}</td><td>{Number(r.quantity_reserved)}</td><td>{Number(r.quantity_fulfilled)}</td><td>{Number(r.quantity_reserved)-Number(r.quantity_fulfilled)-Number(r.quantity_released)}</td><td>{canManageOrders&&<FormDialog title="Libérer une réservation" buttonLabel="Libérer" buttonClassName="button small"><form action={releaseStockReservationAction} className="actions"><input type="hidden" name="reservation_id" value={r.id}/><input type="hidden" name="request_key" value={randomUUID()}/><input name="quantity" aria-label="Quantité à libérer" type="number" min="0.0001" max={Number(r.quantity_reserved)-Number(r.quantity_fulfilled)-Number(r.quantity_released)} step="0.0001" defaultValue={Number(r.quantity_reserved)-Number(r.quantity_fulfilled)-Number(r.quantity_released)}/><button className="button small">Libérer</button></form></FormDialog>}</td></tr>)}</tbody></table></div>}
  </section>
<StockPagination params={params} pageKey="reservation_page" page={reservationPage} count={reservationResult.count} pageSize={pageSize}/>
  <section className="section"><div className="pageHead"><div><h2>Derniers mouvements physiques</h2><p>Registre append-only, origine métier et date d'effet.</p></div></div>
   {!movements.length?<EmptyState title="Aucun mouvement" description="Les mouvements validés apparaîtront ici."/>:<div className="tableWrap"><table><thead><tr><th>Date d'effet</th><th>Article</th><th>Destination</th><th>Emplacement</th><th>Nature</th><th className="right">Variation</th><th>Origine</th></tr></thead><tbody>{(movements as any[]).map(m=><tr key={m.id}><td>{new Date(m.effective_at).toLocaleString("fr-FR")}</td><td>{itemMap.get(m.item_id)?.name||m.item_id}</td><td>{m.stock_bucket==="resale"?"Revente":m.stock_bucket==="company_use"?"Usage interne":m.stock_bucket==="consumption"?"Consommation":"Quarantaine"}</td><td>{locMap.get(m.stock_location_id)?.name||m.stock_location_id}</td><td>{m.movement_kind}</td><td className="right">{Number(m.quantity_delta)>0?"+":""}{Number(m.quantity_delta).toLocaleString("fr-FR")}</td><td>{m.source_type} · {String(m.source_id).slice(0,8)}</td></tr>)}</tbody></table></div>}
  </section>
<StockPagination params={params} pageKey="movement_page" page={movementPage} count={movementResult.count} pageSize={pageSize}/>
  <Suspense fallback={<CriticalPanelSkeleton title="Livraisons et retours de stock" />}>
   <StockDeliveryReturnsPanel supabase={supabase} organizationId={organizationId} items={items as any[]} locations={locations as any[]} canManage={canManage} params={params} page={page} pageSize={pageSize} />
  </Suspense>
  {canManage&&<section className="section card"><h2>Correction d'inventaire</h2><p className="muted">Une correction produit un mouvement compensatoire documenté. Une sortie utilise le CUMP courant; une entrée exige un coût justifié si aucun CUMP n'existe.</p>
   <FormDialog title="Correction d'inventaire" buttonLabel="Corriger le stock"><form action={postStockAdjustmentAction} className="form"><input type="hidden" name="request_key" value={randomUUID()}/>
    <div className="grid2"><div className="field"><label>Article</label><select name="item_id" required defaultValue=""><option value="" disabled>Choisir</option>{(items as any[]).filter(i=>i.tracking_mode==="quantity").map(i=><option key={i.id} value={i.id}>{i.sku} · {i.name}</option>)}</select></div><div className="field"><label>Emplacement</label><select name="stock_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div></div>
    <div className="grid2"><div className="field"><label>Destination</label><select name="stock_bucket" defaultValue="resale"><option value="resale">Revente</option><option value="company_use">Usage interne</option><option value="consumption">Consommation</option><option value="quarantine">Quarantaine</option></select></div><div className="field"><label>Écart de quantité (+ / −)</label><input name="quantity_delta" type="number" step="0.0001" required/></div></div>
    <div className="grid2"><div className="field"><label>Coût unitaire HT pour une entrée</label><input name="unit_cost" type="number" min="0" step="0.01" defaultValue="0"/></div><div className="field"><label>Référence justificatif</label><input name="evidence_reference" maxLength={240}/></div></div>
    <div className="field"><label>Motif</label><input name="reason" minLength={3} maxLength={500} required/></div><button className="button primary">Valider la correction</button>
   </form></FormDialog>
  </section>}
  <Suspense fallback={<CriticalPanelSkeleton title="Historique des transferts" />}>
   <StockTransfersPanel supabase={supabase} organizationId={organizationId} items={items as any[]} locations={locations as any[]} canManage={canManage} params={params} page={page} pageSize={pageSize} />
  </Suspense>
  <Suspense fallback={<CriticalPanelSkeleton title="Corrections d'inventaire" />}>
   <StockAdjustmentsPanel supabase={supabase} organizationId={organizationId} items={items as any[]} params={params} page={page} pageSize={pageSize} />
  </Suspense>
  <Suspense fallback={<CriticalPanelSkeleton title="Événements comptables du stock" />}>
   <StockAccountingEventsPanel supabase={supabase} organizationId={organizationId} canPostAccounting={canPostAccounting} params={params} page={page} pageSize={pageSize} />
  </Suspense>

 </>;
}




async function StockDeliveryReturnsPanel({supabase,organizationId,items,locations,canManage,params,page,pageSize}:{
 supabase:any;organizationId:string;items:any[];locations:any[];canManage:boolean;params:StockSearchParams;page:(key:string)=>number;pageSize:number;
}) {
 const deliveryPage=page("delivery_page"),receiptPage=page("receipt_page"),returnPage=page("return_page");
 const [deliveriesResult,receiptsResult,returnsResult]=await Promise.all([
  supabase.from("sales_deliveries").select("id,delivery_number,order_id,status,delivered_at,delivery_reference",{count:"exact"}).eq("organization_id",organizationId).order("delivered_at",{ascending:false}).order("id",{ascending:false}).range((deliveryPage-1)*pageSize,deliveryPage*pageSize-1),
  supabase.from("goods_receipts").select("id,receipt_number,purchase_order_id,status,received_at",{count:"exact"}).eq("organization_id",organizationId).order("received_at",{ascending:false}).order("id",{ascending:false}).range((receiptPage-1)*pageSize,receiptPage*pageSize-1),
  supabase.from("stock_returns").select("id,return_number,return_type,source_document_id,reason,status,created_at",{count:"exact"}).eq("organization_id",organizationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range((returnPage-1)*pageSize,returnPage*pageSize-1),
 ]);
 if(deliveriesResult.error||receiptsResult.error||returnsResult.error) throw new Error("Impossible de charger les livraisons et retours de stock.");
 const deliveries=deliveriesResult.data??[],receipts=receiptsResult.data??[],returns=returnsResult.data??[];
 const deliveryIds=deliveries.map((row:any)=>row.id),receiptIds=receipts.map((row:any)=>row.id),returnIds=returns.map((row:any)=>row.id);
 const [deliveryLinesResult,receiptLinesResult,returnLinesResult]=await Promise.all([
  deliveryIds.length?supabase.from("sales_delivery_lines").select("id,delivery_id,item_id,stock_location_id,quantity_delivered,unit_cost").eq("organization_id",organizationId).in("delivery_id",deliveryIds):Promise.resolve({data:[],error:null}),
  receiptIds.length?supabase.from("goods_receipt_lines").select("id,goods_receipt_id,purchase_order_line_id,quantity_received,unit_cost,stock_location_id,purchase_order_lines(item_id)").eq("organization_id",organizationId).in("goods_receipt_id",receiptIds):Promise.resolve({data:[],error:null}),
  returnIds.length?supabase.from("stock_return_lines").select("return_id,source_line_type,source_line_id,item_id,quantity,return_condition,stock_bucket,unit_cost").eq("organization_id",organizationId).in("return_id",returnIds):Promise.resolve({data:[],error:null}),
 ]);
 const deliveryLines=deliveryLinesResult.data??[],receiptLines=receiptLinesResult.data??[],returnLines=returnLinesResult.data??[];
 const sourceLineIds=[...deliveryLines.map((line:any)=>line.id),...receiptLines.map((line:any)=>line.id)];
 const sourceReturnResult=sourceLineIds.length?await supabase.from("stock_return_lines")
  .select("source_line_type,source_line_id,quantity,stock_returns!inner(return_type,status)")
  .eq("organization_id",organizationId).eq("stock_returns.status","posted").in("source_line_id",sourceLineIds):{data:[],error:null};
 if(deliveryLinesResult.error||receiptLinesResult.error||returnLinesResult.error||sourceReturnResult.error) throw new Error("Impossible de charger les lignes de livraisons, réceptions et retours.");
 const itemMap=new Map(items.map(item=>[item.id,item]));
 const deliveryMap = new Map<string, { status: string; delivery_number: string }>();
 for (const row of deliveries as Array<{ id: string; status: string; delivery_number: string }>) deliveryMap.set(row.id, row);
 const receiptMap = new Map<string, { status: string; receipt_number: string }>();
 for (const row of receipts as Array<{ id: string; status: string; receipt_number: string }>) receiptMap.set(row.id, row);
 const returnMap = new Map<string, { return_type: string }>();
 for (const row of returns as Array<{ id: string; return_type: string }>) returnMap.set(row.id, row);
 const receiptLinesWithItems=(receiptLines as any[]).map((line:any)=>({...line,item_id:Array.isArray(line.purchase_order_lines)?line.purchase_order_lines[0]?.item_id:line.purchase_order_lines?.item_id}));
 const returnedBySource=new Map<string,number>();
 const returnLinesByReturn=new Map<string,any[]>();
 for(const line of (sourceReturnResult.data??[]) as any[]){
  const related=Array.isArray(line.stock_returns)?line.stock_returns[0]:line.stock_returns;
  const expectedType=line.source_line_type==="sales_delivery_line"?"customer":line.source_line_type==="goods_receipt_line"?"supplier":null;
  if(related?.return_type&&related.return_type===expectedType&&line.source_line_id){
   const key=expectedType+":"+line.source_line_id;
   returnedBySource.set(key,(returnedBySource.get(key)||0)+Number(line.quantity||0));
  }
 }
 for(const line of returnLines as any[]){
  const current=returnLinesByReturn.get(line.return_id)||[];
  current.push(line);
  returnLinesByReturn.set(line.return_id,current);
 }
 const customerReturned=(lineId:string)=>returnedBySource.get("customer:"+lineId)||0;
 const supplierReturned=(lineId:string)=>returnedBySource.get("supplier:"+lineId)||0;
 return <>
  {canManage&&<section className="section grid2">
   <div className="card"><h2>Retour client</h2><p className="muted">Le retour est relié à une ligne de livraison. Un article revendable revient dans le stock de revente; un article endommagé ou à contrôler entre en quarantaine. Cette action enregistre le retour physique, pas encore l'avoir ni le remboursement.</p>
    <FormDialog title="Retour client" buttonLabel="Enregistrer un retour client"><form action={postCustomerStockReturnAction} className="form"><input type="hidden" name="request_key" value={randomUUID()}/>
     <div className="field"><label>Ligne de livraison d'origine</label><select name="delivery_line_id" required defaultValue=""><option value="" disabled>Choisir</option>{(deliveryLines as any[]).filter(l=>deliveryMap.get(l.delivery_id)?.status==="posted"&&Number(l.quantity_delivered)>customerReturned(l.id)).map(l=><option key={l.id} value={l.id}>{deliveryMap.get(l.delivery_id)?.delivery_number} · {itemMap.get(l.item_id)?.name||l.item_id} · reste {Number(l.quantity_delivered)-customerReturned(l.id)}</option>)}</select></div>
     <div className="grid2"><div className="field"><label>Emplacement de retour</label><select name="stock_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div><div className="field"><label>Quantité retournée</label><input name="quantity" type="number" min="0.0001" step="0.0001" required/></div></div>
     <div className="field"><label>État de l'article</label><select name="return_condition" defaultValue="resalable"><option value="resalable">Revendre</option><option value="quarantine">À contrôler</option><option value="damaged">Endommagé</option></select></div>
     <div className="field"><label>Motif et justificatif</label><input name="reason" minLength={3} maxLength={500} required/></div><button className="button">Enregistrer le retour client</button>
    </form></FormDialog>
   </div>
   <div className="card"><h2>Retour fournisseur</h2><p className="muted">Le retour est limité à une réception d'origine et au stock physique disponible. Le coût est repris au CUMP courant de l'emplacement. L'avoir fournisseur et le règlement restent à rapprocher séparément.</p>
    <FormDialog title="Retour fournisseur" buttonLabel="Enregistrer un retour fournisseur"><form action={postSupplierStockReturnAction} className="form"><input type="hidden" name="request_key" value={randomUUID()}/>
     <div className="field"><label>Ligne de réception d'origine</label><select name="receipt_line_id" required defaultValue=""><option value="" disabled>Choisir</option>{receiptLinesWithItems.filter(l=>receiptMap.get(l.goods_receipt_id)?.status==="posted"&&Number(l.quantity_received)>supplierReturned(l.id)).map(l=><option key={l.id} value={l.id}>{receiptMap.get(l.goods_receipt_id)?.receipt_number} · {itemMap.get(l.item_id)?.name||l.item_id} · reste {Number(l.quantity_received)-supplierReturned(l.id)}</option>)}</select></div>
     <div className="grid2"><div className="field"><label>Emplacement de sortie</label><select name="stock_location_id" required defaultValue=""><option value="" disabled>Choisir</option>{(locations as any[]).map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select></div><div className="field"><label>Quantité retournée</label><input name="quantity" type="number" min="0.0001" step="0.0001" required/></div></div>
     <div className="field"><label>Motif et justificatif</label><input name="reason" minLength={3} maxLength={500} required/></div><button className="button">Enregistrer le retour fournisseur</button>
    </form></FormDialog>
   </div>
  </section>}

  <section className="section"><div className="pageHead"><div><h2>Retours enregistrés</h2><p>Chaque retour reste rattaché à sa livraison ou à sa réception d'origine.</p></div></div>
   {!returns.length?<EmptyState title="Aucun retour" description="Les retours clients et fournisseurs apparaîtront ici."/>:<div className="tableWrap"><table><thead><tr><th>Référence</th><th>Type</th><th>Origine</th><th>Articles</th><th>Motif</th><th>Statut</th></tr></thead><tbody>{(returns as any[]).map(r=><tr key={r.id}><td>{r.return_number}</td><td>{r.return_type==="customer"?"Client":"Fournisseur"}</td><td>{String(r.source_document_id).slice(0,8)}</td><td>{(returnLinesByReturn.get(r.id)||[]).map(l=>(itemMap.get(l.item_id)?.name||l.item_id)+" × "+Number(l.quantity)+" · "+l.stock_bucket).join(", ")}</td><td>{r.reason}</td><td>{r.status}</td></tr>)}</tbody></table></div>}
  </section>
  <StockPagination params={params} pageKey="return_page" page={returnPage} count={returnsResult.count} pageSize={pageSize}/>
  <section className="section"><div className="pageHead"><div><h2>Réceptions fournisseurs</h2><p>Réceptions et lignes chargées par page ; toutes les lignes de chaque réception affichée restent présentes.</p></div></div>
   {!receipts.length?<EmptyState title="Aucune réception" description="Les réceptions validées apparaîtront ici."/>:<div className="tableWrap"><table><thead><tr><th>Référence</th><th>Commande fournisseur</th><th>Articles</th><th>Date</th><th>Statut</th></tr></thead><tbody>{receipts.map((receipt:any)=><tr key={receipt.id}><td>{receipt.receipt_number}</td><td>{String(receipt.purchase_order_id).slice(0,8)}</td><td>{receiptLinesWithItems.filter((line:any)=>line.goods_receipt_id===receipt.id).map((line:any)=>(itemMap.get(line.item_id)?.name||line.item_id)+" × "+Number(line.quantity_received)).join(", ")}</td><td>{receipt.received_at?new Date(receipt.received_at).toLocaleString("fr-FR"):"—"}</td><td>{receipt.status}</td></tr>)}</tbody></table></div>}
  </section>
  <StockPagination params={params} pageKey="receipt_page" page={receiptPage} count={receiptsResult.count} pageSize={pageSize}/>
  <section className="section"><div className="pageHead"><div><h2>Livraisons clients</h2><p>Une annulation ajoute un mouvement compensatoire. Une livraison déjà facturée doit passer par un retour et un avoir.</p></div></div>
   {!deliveries.length?<EmptyState title="Aucune livraison" description="Les livraisons validées apparaîtront ici."/>:<div className="tableWrap"><table><thead><tr><th>Référence</th><th>Commande</th><th>Articles</th><th>Date</th><th>Statut</th><th>Action</th></tr></thead><tbody>{(deliveries as any[]).map(d=><tr key={d.id}><td>{d.delivery_number}</td><td>{String(d.order_id).slice(0,8)}</td><td>{(deliveryLines as any[]).filter(l=>l.delivery_id===d.id).map(l=>(itemMap.get(l.item_id)?.name||l.item_id)+" × "+Number(l.quantity_delivered)).join(", ")}</td><td>{new Date(d.delivered_at).toLocaleString("fr-FR")}</td><td>{d.status}</td><td>{canManage&&d.status==="posted"&&<FormDialog title="Annuler une livraison" buttonLabel="Annuler" buttonClassName="button small"><form action={cancelSalesDeliveryAction}><input type="hidden" name="request_key" value={randomUUID()}/><input type="hidden" name="delivery_id" value={d.id}/><input name="reason" required minLength={3} maxLength={500} placeholder="Motif d'annulation"/><button className="button small">Annuler</button></form></FormDialog>}</td></tr>)}</tbody></table></div>}
  </section>
  <StockPagination params={params} pageKey="delivery_page" page={deliveryPage} count={deliveriesResult.count} pageSize={pageSize}/>
  <StockPagination params={params} pageKey="receipt_page" page={receiptPage} count={receiptsResult.count} pageSize={pageSize}/>

 </>;
}

async function StockTransfersPanel({ supabase, organizationId, items, locations, canManage, params, page, pageSize }: {
 supabase: any; organizationId: string; items: any[]; locations: any[]; canManage: boolean; params:StockSearchParams; page:(key:string)=>number; pageSize:number;
}) {
 const currentPage=page("transfer_page");
 const {data:rowsData,error:transfersError,count}=await supabase.from("stock_transfers").select("id,transfer_number,source_location_id,destination_location_id,reason,transferred_at,status",{count:"exact"}).eq("organization_id",organizationId).order("transferred_at",{ascending:false}).order("id",{ascending:false}).range((currentPage-1)*pageSize,currentPage*pageSize-1);
 const rows=rowsData??[];
 const ids=rows.map((row:any)=>row.id);
 const linesResult=ids.length?await supabase.from("stock_transfer_lines").select("transfer_id,item_id,stock_bucket,quantity,unit_cost").eq("organization_id",organizationId).in("transfer_id",ids):{data:[],error:null};
 if(transfersError||linesResult.error) throw new Error("Impossible de charger les transferts de stock.");
 const itemMap=new Map(items.map(item=>[item.id,item]));
 const locationMap=new Map(locations.map(location=>[location.id,location]));
 const lines=linesResult.data??[];
 return <><section className="section"><div className="pageHead"><div><h2>Transferts enregistrés</h2><p>Historique chargé indépendamment des livraisons, retours et ajustements.</p></div></div>
 {!rows.length?<EmptyState title="Aucun transfert" description="Les transferts validés apparaîtront ici."/>:<div className="tableWrap"><table><thead><tr><th>Référence</th><th>Articles</th><th>De</th><th>Vers</th><th>Motif</th><th>Date</th><th>Statut</th></tr></thead><tbody>{rows.map((transfer:any)=><tr key={transfer.id}><td>{transfer.transfer_number}</td><td>{lines.filter((line:any)=>line.transfer_id===transfer.id).map((line:any)=>{const item=itemMap.get(line.item_id);return (item?.name||line.item_id)+" × "+Number(line.quantity)+" ("+line.stock_bucket+")";}).join(", ")}</td><td>{locationMap.get(transfer.source_location_id)?.name||"—"}</td><td>{locationMap.get(transfer.destination_location_id)?.name||"—"}</td><td>{transfer.reason}</td><td>{new Date(transfer.transferred_at).toLocaleString("fr-FR")}</td><td>{transfer.status}{canManage&&transfer.status==="posted"&&<FormDialog title="Annuler un transfert" buttonLabel="Annuler" buttonClassName="button small"><form action={cancelStockTransferAction}><input type="hidden" name="request_key" value={randomUUID()}/><input type="hidden" name="transfer_id" value={transfer.id}/><input name="reason" required minLength={3} maxLength={500} placeholder="Motif d'annulation"/><button className="button small">Annuler</button></form></FormDialog>}</td></tr>)}</tbody></table></div>}
 </section><StockPagination params={params} pageKey="transfer_page" page={currentPage} count={count} pageSize={pageSize}/></>;
}

async function StockAdjustmentsPanel({ supabase, organizationId, items, params, page, pageSize }: { supabase:any; organizationId:string; items:any[]; params:StockSearchParams; page:(key:string)=>number; pageSize:number }) {
 const currentPage=page("adjustment_page");
 const {data:rowsData,error:adjustmentsError,count}=await supabase.from("stock_adjustments").select("id,adjustment_number,reason,evidence_reference,status,created_at",{count:"exact"}).eq("organization_id",organizationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range((currentPage-1)*pageSize,currentPage*pageSize-1);
 const rows=rowsData??[],ids=rows.map((row:any)=>row.id);
 const linesResult=ids.length?await supabase.from("stock_adjustment_lines").select("adjustment_id,item_id,stock_location_id,stock_bucket,quantity_delta,unit_cost").eq("organization_id",organizationId).in("adjustment_id",ids):{data:[],error:null};
 if(adjustmentsError||linesResult.error) throw new Error("Impossible de charger les corrections d'inventaire.");
 const itemMap=new Map(items.map(item=>[item.id,item]));
 const lines=linesResult.data??[];
 return <><section className="section"><div className="pageHead"><div><h2>Corrections d'inventaire</h2><p>Historique indépendant des autres mouvements.</p></div></div>
 {!rows.length?<EmptyState title="Aucune correction" description="Les corrections d'inventaire apparaîtront ici."/>:<div className="tableWrap"><table><thead><tr><th>Référence</th><th>Articles</th><th>Motif</th><th>Justificatif</th><th>Statut</th></tr></thead><tbody>{rows.map((adjustment:any)=><tr key={adjustment.id}><td>{adjustment.adjustment_number}</td><td>{lines.filter((line:any)=>line.adjustment_id===adjustment.id).map((line:any)=>(itemMap.get(line.item_id)?.name||line.item_id)+" "+(Number(line.quantity_delta)>0?"+":"")+Number(line.quantity_delta)+" · "+line.stock_bucket).join(", ")}</td><td>{adjustment.reason}</td><td>{adjustment.evidence_reference||"—"}</td><td>{adjustment.status}</td></tr>)}</tbody></table></div>}
 </section><StockPagination params={params} pageKey="adjustment_page" page={currentPage} count={count} pageSize={pageSize}/></>;
}

async function StockAccountingEventsPanel({ supabase, organizationId, canPostAccounting, params, page, pageSize }: { supabase:any; organizationId:string; canPostAccounting:boolean; params:StockSearchParams; page:(key:string)=>number; pageSize:number }) {
 const currentPage=page("accounting_event_page");
 const {data,error,count}=await supabase.from("accounting_event_outbox").select("id,source_id,event_type,payload,status,journal_entry_id,last_error,created_at,attempted_at,posted_at",{count:"exact"}).eq("organization_id",organizationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range((currentPage-1)*pageSize,currentPage*pageSize-1);
 if(error) throw new Error("Impossible de charger les événements comptables du stock.");
 const rows=data??[];
 return <><section className="section"><div className="pageHead"><div><h2>Événements comptables du stock</h2><p>Lecture indépendante : les mouvements physiques restent enregistrés même si une période comptable doit être régularisée.</p></div></div>
 {!rows.length?<EmptyState title="Aucun événement comptable de stock" description="Les entrées de marchandises et sorties livrées seront tracées ici."/>:<div className="tableWrap"><table><thead><tr><th>Événement</th><th>Source</th><th>Montant</th><th>Statut</th><th>Dernière tentative</th><th>Action</th></tr></thead><tbody>{rows.map((event:any)=><tr key={event.id}><td>{event.event_type==="stock_receipt"?"Réception de marchandises":event.event_type==="stock_issue"?"Sortie pour livraison":event.event_type==="stock_return"?"Retour client / annulation":event.event_type==="stock_supplier_return"?"Retour fournisseur":event.event_type==="stock_adjustment_in"?"Correction positive":"Correction négative"}</td><td>{String(event.source_id).slice(0,8)}</td><td>{Number(event.payload?.amount||0).toLocaleString("fr-FR")} {event.payload?.currency||"MGA"}</td><td>{event.status==="posted"?"Comptabilisé":"En attente"}{event.last_error&&<div className="muted">{event.last_error}</div>}{event.journal_entry_id&&<div className="muted">Journal {String(event.journal_entry_id).slice(0,8)}</div>}</td><td>{event.attempted_at?new Date(event.attempted_at).toLocaleString("fr-FR"):"—"}</td><td>{canPostAccounting&&event.status==="pending"&&<FormDialog title="Retenter la comptabilisation" buttonLabel="Retenter" buttonClassName="button small"><form action={processStockAccountingEventAction}><input type="hidden" name="event_id" value={event.id}/><button className="button small">Retenter la comptabilisation</button></form></FormDialog>}</td></tr>)}</tbody></table></div>}
 </section><StockPagination params={params} pageKey="accounting_event_page" page={currentPage} count={count} pageSize={pageSize}/></>;
}

export default function StockOperationsPagePage(props: any) { return <ProgressiveModuleBoundary title="Mouvements de stock" description="Chargement progressif de l’espace Mouvements de stock."><StockOperationsPageWorkspace {...props} /></ProgressiveModuleBoundary>; }
