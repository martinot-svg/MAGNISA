"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useFormDialogAction } from "@/components/form-dialog";
import type { FormEvent } from "react";
import { calculateCommercialLine, unitPriceFromHt, type PriceEntryMode } from "@/lib/commercial-pricing";

type Service={id:string;name:string;unit_price:number;tax_rate:number;unit?:string|null};
type Customer={id:string;name:string};
type Line={service_id:string;quantity:number;discount_pct:number;unit_price:number};
type Props={services:Service[];customers:Customer[];initialCustomerId?:string;validUntil?:string;priceEntryMode:PriceEntryMode|null;amountDisplayMode?:"ht"|"ttc"|"both";action:(data:FormData)=>void|Promise<void>};
const amount=(value:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(value);
const emptyCalculation={unitPriceHt:0,gross:0,discount:0,ht:0,tax:0,ttc:0};

export function QuoteBuilder({services,customers,initialCustomerId,validUntil,priceEntryMode,amountDisplayMode="both",action}:Props){
 const dialogAction=useFormDialogAction(action);
 const mode=priceEntryMode||"ht";
 const initialService=services[0];
 const [customerId,setCustomerId]=useState(initialCustomerId||"");
 const [date,setDate]=useState(validUntil||"");
 const [lines,setLines]=useState<Line[]>([{service_id:initialService?.id||"",quantity:1,discount_pct:0,unit_price:initialService?unitPriceFromHt(Number(initialService.unit_price||0),Number(initialService.tax_rate||0),mode):0}]);
 const update=(index:number,patch:Partial<Line>)=>setLines(current=>current.map((line,i)=>i===index?{...line,...patch}:line));
 const calculated=useMemo(()=>lines.map(line=>{
  const service=services.find(s=>s.id===line.service_id);
  const rate=Number(service?.tax_rate??0);
  const valid=!!service&&Number.isFinite(line.quantity)&&line.quantity>0&&Number.isFinite(line.unit_price)&&line.unit_price>=0&&Number.isFinite(line.discount_pct)&&line.discount_pct>=0&&line.discount_pct<=100&&Number.isFinite(rate)&&rate>=0&&rate<=100;
  const calc=valid?calculateCommercialLine({quantity:line.quantity,unitPrice:line.unit_price,discountPct:line.discount_pct,taxRate:rate,priceEntryMode:mode}):emptyCalculation;
  return {...line,service,taxRate:rate,...calc};
 }),[lines,services,mode]);
 const totals=calculated.reduce((a,l)=>({ht:a.ht+l.ht,tax:a.tax+l.tax,ttc:a.ttc+l.ttc}),{ht:0,tax:0,ttc:0});
 const valid=!!priceEntryMode&&!!customerId&&!!date&&lines.length>0&&calculated.every(l=>l.service&&Number.isFinite(l.quantity)&&l.quantity>0&&Number.isFinite(l.unit_price)&&l.unit_price>=0&&l.discount_pct>=0&&l.discount_pct<=100&&l.taxRate>=0&&l.taxRate<=100);
 const submit=(e:FormEvent<HTMLFormElement>)=>{if(!valid)e.preventDefault()};
 const addLine=()=>{const s=services[0];setLines(v=>[...v,{service_id:s?.id||"",quantity:1,discount_pct:0,unit_price:s?unitPriceFromHt(Number(s.unit_price||0),Number(s.tax_rate||0),mode):0}])};
 return <form action={dialogAction} onSubmit={submit} className="form">
 <input type="hidden" name="customer_id" value={customerId}/><input type="hidden" name="valid_until" value={date}/><input type="hidden" name="lines" value={JSON.stringify(lines)}/>
 {!priceEntryMode&&<p className="error">Le mode de saisie HT/TTC n’est pas configuré. Choisis-le dans les <Link href="/parametres">paramètres de l’entreprise</Link> avant de créer un devis.</p>}
 <div className="grid2"><div className="field"><label>Client</label><select value={customerId} onChange={e=>setCustomerId(e.target.value)} required><option value="">Sélectionner un client</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div><div className="field"><label>Valable jusqu'au</label><input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></div></div>
 <div><div className="row" style={{justifyContent:"space-between",alignItems:"center"}}><h3>Prestations du devis</h3><button type="button" className="button" onClick={addLine} disabled={!services.length}>+ Ajouter une prestation</button></div>
 {lines.map((line,index)=>{const calc=calculated[index];return <div className="card" key={index} style={{marginBottom:12}}><div className="row" style={{justifyContent:"space-between",alignItems:"center"}}><strong>Prestation {index+1}</strong>{lines.length>1&&<button type="button" className="button" onClick={()=>setLines(v=>v.filter((_,i)=>i!==index))}>Supprimer</button>}</div>
 <div className="grid2"><div className="field"><label>Prestation</label><select value={line.service_id} onChange={e=>{const s=services.find(x=>x.id===e.target.value);update(index,{service_id:e.target.value,unit_price:s?unitPriceFromHt(Number(s.unit_price||0),Number(s.tax_rate||0),mode):0})}} required><option value="">Sélectionner</option>{services.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div><div className="field"><label>Prix unitaire {priceEntryMode?.toUpperCase()||"—"}</label><input type="number" min="0" step="0.01" value={line.unit_price} onChange={e=>update(index,{unit_price:Number(e.target.value)})} required/></div></div>
 <div className="grid2"><div className="field"><label>Quantité</label><input type="number" min="0.01" step="0.01" value={line.quantity} onChange={e=>update(index,{quantity:Number(e.target.value)})} required/></div><div className="field"><label>Remise (%)</label><input type="number" min="0" max="100" step="0.01" value={line.discount_pct} onChange={e=>update(index,{discount_pct:Number(e.target.value)})} required/></div></div>
 {calc.service&&<div className="grid2">{amountDisplayMode!=="ttc"&&<div><span className="muted">Taux de taxe : {calc.taxRate}%</span><div>Montant HT : <strong>{amount(calc.ht)} Ar</strong></div></div>}{amountDisplayMode==="both"&&<div><span className="muted">Taxe : {amount(calc.tax)} Ar</span></div>}{amountDisplayMode!=="ht"&&<div><span className="muted">Montant TTC</span><div><strong>{amount(calc.ttc)} Ar</strong></div></div>}</div>}</div>})}</div>
 <section className="card" aria-live="polite" aria-label="Aperçu actualisé du devis">
  <p className="eyebrow">Aperçu en direct</p><h3>Devis — contenu provisoire</h3>
  <p><strong>Client :</strong> {customers.find(c=>c.id===customerId)?.name||"À sélectionner"}</p>
  <p><strong>Valable jusqu'au :</strong> {date||"À définir"}</p>
  <div className="table-wrap"><table><thead><tr><th>Prestation</th><th>Qté</th><th>Prix unitaire</th><th>Total TTC</th></tr></thead><tbody>
  {calculated.map((line,index)=><tr key={index}><td>{line.service?.name||"Prestation à sélectionner"}</td><td>{amount(line.quantity)}</td><td>{amount(line.unit_price)} {priceEntryMode?.toUpperCase()||""}</td><td>{amount(line.ttc)} Ar</td></tr>)}
  </tbody></table></div>
  <p><strong>Total estimatif TTC : {amount(totals.ttc)} Ar</strong></p>
  <p className="muted">Cet aperçu se met à jour pendant la saisie. Le document officiel sera généré après enregistrement et confirmation.</p>
 </section>
 <div className="card"><h3>Récapitulatif du devis</h3>{amountDisplayMode!=="ttc"&&<div className="row" style={{justifyContent:"space-between"}}><span>Total HT</span><strong>{amount(totals.ht)} Ar</strong></div>}{amountDisplayMode==="both"&&<div className="row" style={{justifyContent:"space-between"}}><span>Taxes</span><strong>{amount(totals.tax)} Ar</strong></div>}{amountDisplayMode!=="ht"&&<div className="row" style={{justifyContent:"space-between"}}><span>Total TTC</span><strong>{amount(totals.ttc)} Ar</strong></div>}</div>
 <button className="button primary" disabled={!valid||!services.length||!customers.length}>Créer le devis brouillon</button>
 {(!services.length||!customers.length)&&<p className="error">Ajoute au moins un client et une prestation au préalable.</p>}
 </form>;
}
