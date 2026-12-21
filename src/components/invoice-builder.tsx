"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useFormDialogAction } from "@/components/form-dialog";
import type { FormEvent } from "react";
import { calculateCommercialLine, unitPriceFromHt, type PriceEntryMode } from "@/lib/commercial-pricing";

type Line={
 line_kind:"service"|"merchandise";
 service_id?:string;
 item_id?:string;
 description?:string;
 unit?:string|null;
 quantity:number;
 discount_pct:number;
 unit_price:number;
 order_line_id?:string;
 tax_rate?:number;
 max_quantity?:number;
};
type Service={id:string;name:string;unit_price:number;tax_rate:number;unit?:string|null};
type Customer={id:string;name:string};
type InitialLine=Partial<Line>&Pick<Line,"line_kind"|"quantity"|"discount_pct"|"unit_price">;
const emptyCalculation={unitPriceHt:0,gross:0,discount:0,ht:0,tax:0,ttc:0};

export function InvoiceBuilder({services,customers,initialLines,initialCustomerId,dueDate,orderId,priceEntryMode,amountDisplayMode="both",action}:{services:Service[];customers:Customer[];initialLines:InitialLine[];initialCustomerId?:string;dueDate:string;orderId?:string|null;priceEntryMode:PriceEntryMode|null;amountDisplayMode?:"ht"|"ttc"|"both";action:(formData:FormData)=>void|Promise<void>}){
 const dialogAction=useFormDialogAction(action);
 const mode=priceEntryMode||"ht";
 const initial=()=>initialLines.length
  ?initialLines.map(l=>({...l,service_id:l.service_id||"",unit_price:Number(l.unit_price??services.find(s=>s.id===l.service_id)?.unit_price??0)}))
  :orderId?[]:[{line_kind:"service" as const,service_id:services[0]?.id||"",quantity:1,discount_pct:0,unit_price:services[0]?unitPriceFromHt(Number(services[0].unit_price||0),Number(services[0].tax_rate||0),mode):0,tax_rate:Number(services[0]?.tax_rate||0)}];
 const [customerId,setCustomerId]=useState(initialCustomerId||"");
 const [lines,setLines]=useState<Line[]>(initial);
 const update=(index:number,patch:Partial<Line>)=>setLines(v=>v.map((l,i)=>i===index?{...l,...patch}:l));
 const calculated=useMemo(()=>lines.map(l=>{
  const service=l.line_kind==="service"?services.find(s=>s.id===l.service_id):undefined;
  const rate=Number(l.tax_rate??service?.tax_rate??0);
  const sourcePriced=l.line_kind==="merchandise"||!!l.order_line_id;
  const inputMode:PriceEntryMode=sourcePriced?"ht":mode;
  const lineValid=Number.isFinite(l.quantity)&&l.quantity>0&&Number.isFinite(l.unit_price)&&l.unit_price>=0&&Number.isFinite(l.discount_pct)&&l.discount_pct>=0&&l.discount_pct<=100&&Number.isFinite(rate)&&rate>=0&&rate<=100;
  const calc=lineValid?calculateCommercialLine({quantity:l.quantity,unitPrice:l.unit_price,discountPct:l.discount_pct,taxRate:rate,priceEntryMode:inputMode}):emptyCalculation;
  return {...l,service,tax_rate:rate,sourcePriced,...calc};
 }),[lines,services,mode]);
 const totals=calculated.reduce((a,l)=>({ht:a.ht+l.ht,tax:a.tax+l.tax,ttc:a.ttc+l.ttc}),{ht:0,tax:0,ttc:0});
 const fmt=(v:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(v);
 const valid=!!customerId&&lines.length>0&&(!!orderId||!!priceEntryMode)&&calculated.every(l=>
  l.quantity>0&&Number.isFinite(l.quantity)&&l.unit_price>=0&&Number.isFinite(l.unit_price)&&l.discount_pct>=0&&l.discount_pct<=100&&l.tax_rate>=0&&l.tax_rate<=100&&
  (l.line_kind==="service"?!!l.service&&(!l.order_line_id||(!!l.max_quantity&&l.quantity<=l.max_quantity)):!!l.item_id&&!!l.order_line_id&&!!l.max_quantity&&l.quantity<=l.max_quantity)
 );
 const submit=(e:FormEvent<HTMLFormElement>)=>{if(!valid)e.preventDefault()};
 const addService=()=>{const s=services[0];setLines(v=>[...v,{line_kind:"service",service_id:s?.id||"",quantity:1,discount_pct:0,unit_price:s?unitPriceFromHt(Number(s.unit_price||0),Number(s.tax_rate||0),mode):0,tax_rate:Number(s?.tax_rate||0)}])};
 return <form action={dialogAction} onSubmit={submit} className="form">
  <input type="hidden" name="customer_id" value={customerId}/>
  <input type="hidden" name="due_date" value={dueDate}/>
  <input type="hidden" name="order_id" value={orderId||""}/>
  <input type="hidden" name="lines" value={JSON.stringify(lines)}/>
  {!priceEntryMode&&!orderId&&<p className="error">Le mode de saisie HT/TTC n’est pas configuré. Choisis-le dans les <Link href="/parametres">paramètres de l’entreprise</Link> avant de créer une facture directe.</p>}
  <div className="grid2"><div className="field"><label>Client</label><select value={customerId} onChange={e=>setCustomerId(e.target.value)} required><option value="">Sélectionner</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div><div className="field"><label>Échéance</label><input type="date" value={dueDate} readOnly/></div></div>
  <div>
   <div className="row" style={{justifyContent:"space-between",alignItems:"center"}}><h3>Lignes de la facture</h3>{!orderId&&<button type="button" className="button" disabled={!services.length} onClick={addService}>+ Ajouter une prestation</button>}</div>
   {!lines.length&&<p className="muted">Aucune quantité n'est actuellement facturable sur cette commande. Les marchandises ne deviennent facturables qu'après leur livraison.</p>}
   {lines.map((line,index)=>{const c=calculated[index];const priceLabel=c.sourcePriced?"Prix unitaire HT (commande)":`Prix unitaire ${priceEntryMode?.toUpperCase()||"—"}`;return <div className="card" key={index} style={{marginBottom:12}}>
    <div className="row" style={{justifyContent:"space-between",alignItems:"center"}}><strong>{line.line_kind==="service"?"Prestation":"Marchandise"} {index+1}</strong>{lines.length>1&&!line.order_line_id&&<button type="button" className="button" onClick={()=>setLines(v=>v.filter((_,i)=>i!==index))}>Supprimer</button>}</div>
    {line.line_kind==="service"
     ?<div className="grid2"><div className="field"><label>Prestation</label><select value={line.service_id||""} disabled={!!line.order_line_id} onChange={e=>{const s=services.find(x=>x.id===e.target.value);update(index,{service_id:e.target.value,unit_price:s?unitPriceFromHt(Number(s.unit_price||0),Number(s.tax_rate||0),mode):0,tax_rate:Number(s?.tax_rate||0),order_line_id:undefined,max_quantity:undefined})}} required><option value="">Sélectionner</option>{services.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div><div className="field"><label>{priceLabel}</label><input type="number" min="0" step="0.01" value={line.unit_price} readOnly={!!line.order_line_id} onChange={e=>update(index,{unit_price:Number(e.target.value)})} required/></div></div>
     :<div className="grid2"><div className="field"><label>Article livré</label><input value={line.description||"Article du catalogue"} readOnly/><input type="hidden" value={line.item_id||""}/></div><div className="field"><label>Prix unitaire HT (commande)</label><input value={fmt(line.unit_price)} readOnly/></div></div>}
    <div className="grid2"><div className="field"><label>Quantité à facturer</label><input type="number" min="0.01" max={line.max_quantity} step="0.01" value={line.quantity} onChange={e=>update(index,{quantity:Number(e.target.value)})} required/></div><div className="field"><label>Remise (%)</label><input type="number" min="0" max="100" step="0.01" value={line.discount_pct} readOnly={c.sourcePriced} onChange={e=>update(index,{discount_pct:Number(e.target.value)})} required/></div></div>
    <div className="grid2">{amountDisplayMode!=="ttc"&&<div><span className="muted">Taux de taxe : {c.tax_rate}%</span><div>Montant HT : <strong>{fmt(c.ht)} Ar</strong></div></div>}{amountDisplayMode==="both"&&<div><span className="muted">Taxe : {fmt(c.tax)} Ar</span></div>}{amountDisplayMode!=="ht"&&<div><span className="muted">Montant TTC</span><div><strong>{fmt(c.ttc)} Ar</strong></div></div>}</div>
   </div>})}
  </div>
  <section className="card" aria-live="polite" aria-label="Aperçu actualisé de la facture">
   <p className="eyebrow">Aperçu en direct</p><h3>Facture — contenu provisoire</h3>
   <p><strong>Client :</strong> {customers.find(c=>c.id===customerId)?.name||"À sélectionner"}</p>
   <p><strong>Échéance :</strong> {dueDate||"À définir"}</p>
   <div className="table-wrap"><table><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Total TTC</th></tr></thead><tbody>
   {calculated.map((line,index)=><tr key={index}><td>{line.service?.name||line.description||"Ligne à compléter"}</td><td>{fmt(line.quantity)}</td><td>{fmt(line.unit_price)} {line.sourcePriced?"HT":priceEntryMode?.toUpperCase()||""}</td><td>{fmt(line.ttc)} Ar</td></tr>)}
   </tbody></table></div>
   <p><strong>Total estimatif TTC : {fmt(totals.ttc)} Ar</strong></p>
   <p className="muted">Cet aperçu se met à jour pendant la saisie. La facture reste un brouillon jusqu'à son émission explicite.</p>
  </section>
  <div className="card"><h3>Récapitulatif de la facture</h3>{amountDisplayMode!=="ttc"&&<div className="row" style={{justifyContent:"space-between"}}><span>Total HT</span><strong>{fmt(totals.ht)} Ar</strong></div>}{amountDisplayMode==="both"&&<div className="row" style={{justifyContent:"space-between"}}><span>Taxes</span><strong>{fmt(totals.tax)} Ar</strong></div>}{amountDisplayMode!=="ht"&&<div className="row" style={{justifyContent:"space-between"}}><span>Total TTC</span><strong>{fmt(totals.ttc)} Ar</strong></div>}</div>
  <button className="button primary" disabled={!valid||!customers.length}>Créer la facture brouillon</button>
 </form>;
}
