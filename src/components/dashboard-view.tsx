"use client";
import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {FinanceChart,VisualizationType} from "@/components/finance-chart";
import { DisplayAmount } from "@/components/currency-display-context";
import { Settings2 } from "lucide-react";

type Month={key:string;label:string;revenue:number;receipts:number;expenses:number};
type Age={label:string;value:number};
type Item={id:string;label:string;value?:string;amount?:number};
const initial=["revenue","receipts","expenses","receivables","cash","overdue","overdue_amount","quotes","debts"];
type Mode="mixed"|"kpi"|"charts";
type Arrangement="standard"|"compact";
function AnimatedValue({value}:{value:string}){const [display,setDisplay]=useState(value);useEffect(()=>{const match=value.match(/^([^\d-]*)(-?[\d\s\u00a0\u202f.,]+)(.*)$/);if(!match){setDisplay(value);return;}const original=match[2];const normalized=original.replace(/[\s\u00a0\u202f]/g,"").replace(",",".");const numeric=Number(normalized);if(!Number.isFinite(numeric)||numeric===0||typeof window==="undefined"||window.matchMedia("(prefers-reduced-motion: reduce)").matches){setDisplay(value);return;}const separator=original.includes(",")?",":".";const decimals=original.includes(separator)?original.split(separator).pop()?.length||0:0;const fmt=new Intl.NumberFormat("fr-FR",{minimumFractionDigits:decimals,maximumFractionDigits:decimals});let frame=0;const start=performance.now();const step=(t:number)=>{const progress=Math.min(1,(t-start)/420);const eased=1-Math.pow(1-progress,3);setDisplay(match[1]+fmt.format(numeric*eased)+match[3]);if(progress<1)frame=requestAnimationFrame(step);else setDisplay(value)};frame=requestAnimationFrame(step);return()=>cancelAnimationFrame(frame)},[value]);return <span>{display}</span>}
export function DashboardView({organizationId,items,months,age,cashByType,debtBreakdown,currency,mixedCurrencyAccounts,scope="overview"}:{organizationId:string;items:Item[];months:Month[];age:Age[];cashByType:{label:string;value:number}[];debtBreakdown:{label:string;value:number}[];currency:string;mixedCurrencyAccounts:boolean;scope?:string}){
 const scopedInitial=useMemo(()=>initial.filter(id=>items.some(item=>item.id===id)),[items]);
 const [mode,setMode]=useState<Mode>("mixed");
 const [arrangement,setArrangement]=useState<Arrangement>("standard");
 const [selected,setSelected]=useState<string[]>(scopedInitial);
 const [order,setOrder]=useState<string[]>(scopedInitial);
 const [ready,setReady]=useState(false);
 const [sizes,setSizes]=useState<Record<string,number>>({});
 const [graphOrder,setGraphOrder]=useState(["activity","aging","cash","commercial","debts"]);
 const [dragging,setDragging]=useState<string|null>(null);
 const [period,setPeriod]=useState<3|6|12>(6);
 const [chartTypes,setChartTypes]=useState<Record<string,VisualizationType>>({activity:"bar",aging:"horizontal",cash:"donut",debts:"stacked",commercial:"bar"});
 const key="magnisa:dashboard:v1:"+organizationId+(scope==="overview"?"":":"+scope);
 useEffect(()=>{try{const raw=localStorage.getItem(key);if(raw){const p=JSON.parse(raw);if(["mixed","kpi","charts"].includes(p.mode))setMode(p.mode);if(["standard","compact"].includes(p.arrangement))setArrangement(p.arrangement);if(Array.isArray(p.selected))setSelected(scopedInitial.filter(x=>p.selected.includes(x)));if(Array.isArray(p.order))setOrder([...p.order.filter((x:unknown)=>typeof x==="string"&&scopedInitial.includes(x as string)),...scopedInitial.filter(x=>!p.order.includes(x))]);if(p.sizes&&typeof p.sizes==="object")setSizes(Object.fromEntries(Object.entries(p.sizes).filter(([k,v])=>[...initial,"activity","aging","cash","commercial","debts"].includes(k)&&[1,2].includes(Number(v))).map(([k,v])=>[k,Number(v)])) as Record<string,number>);if([3,6,12].includes(p.period))setPeriod(p.period);if(p.chartTypes&&typeof p.chartTypes==="object"){const valid=Object.entries(p.chartTypes).filter(([k,v])=>["activity","aging","cash","debts","commercial"].includes(k)&&["bar","horizontal","line","donut","stacked","area"].includes(String(v)));setChartTypes(old=>({...old,...Object.fromEntries(valid) as Record<string,VisualizationType>}));}if(Array.isArray(p.graphOrder))setGraphOrder([...p.graphOrder.filter((x:unknown)=>typeof x==="string"&&["activity","aging","cash","commercial","debts"].includes(x as string)),...["activity","aging","cash","commercial","debts"].filter(x=>!p.graphOrder.includes(x))]);}}catch{}setReady(true)},[key,scopedInitial]);
 useEffect(()=>{if(ready)try{localStorage.setItem(key,JSON.stringify({mode,arrangement,selected,order,sizes,graphOrder,period,chartTypes}));}catch{}},[key,ready,mode,arrangement,selected,order,sizes,graphOrder,period,chartTypes]);
 const ordered=order.map(id=>items.find(item=>item.id===id)).filter((item):item is Item=>Boolean(item&&selected.includes(item.id)));
 function move(id:string,direction:number){setOrder(prev=>{const copy=[...prev];const i=copy.indexOf(id),j=i+direction;if(j<0||j>=copy.length)return prev;[copy[i],copy[j]]=[copy[j],copy[i]];return copy})}
 function dropCard(target:string,type:"kpi"|"chart"){if(!dragging)return;const [dragType,source]=dragging.split(":");if(dragType!==type||source===target){setDragging(null);return;}const setter=type==="kpi"?setOrder:setGraphOrder;setter(old=>{const next=old.filter(id=>id!==source);const index=next.indexOf(target);if(index<0)return old;next.splice(index,0,source);return next});setDragging(null)}
 function widthOf(id:string){return sizes[id]===2?6:(arrangement==="compact"?3:4)}
 function resizeControl(id:string){return <button type="button" className="btn" style={{fontSize:12,padding:"4px 8px"}} onClick={()=>setSizes(old=>({...old,[id]:old[id]===2?1:2}))} aria-label={"Redimensionner "+id}>{sizes[id]===2?"Réduire":"Agrandir"}</button>}
 const windowMonths=months.slice(-period);
 const chartOptions:[VisualizationType,string][]=[["bar","Colonnes groupées"],["horizontal","Barres horizontales"],["line","Courbes"],["donut","Anneau"],["stacked","Colonnes empilées"],["area","Aires"]];
 const showKpi=mode!=="charts",showCharts=mode!=="kpi";
 const sectionTitle=scope==="commercial"?"Indicateurs commerciaux":scope==="treasury"?"Indicateurs de trésorerie":"Indicateurs";
 return <div className="section magnisa-dashboard">
  <details className="magnisa-dashboard-toolbar magnisa-dashboard-settings" style={{marginBottom:16}}>
   <summary className="magnisa-dashboard-settings-summary">
    <strong>{sectionTitle}</strong>
    <span className="magnisa-dashboard-settings-trigger"><Settings2 size={15} aria-hidden="true"/><span>{period} mois · {arrangement==="standard"?"Standard":"Compact"}</span></span>
   </summary>
   <div className="magnisa-dashboard-settings-panel">
   <div className="magnisa-toolbar-fields" style={{display:"flex",gap:16,flexWrap:"wrap",alignItems:"end"}}>
    <label style={{display:"grid",gap:6,flex:"1 1 200px"}}>Mode de visualisation
     <select className="input" aria-label="Mode de visualisation" value={mode} onChange={e=>setMode(e.target.value as Mode)}>
      <option value="mixed">Vue combinée - KPI et graphiques</option><option value="kpi">Indicateurs KPI</option><option value="charts">Graphiques</option>
     </select>
    </label>
    <label style={{display:"grid",gap:6,flex:"1 1 170px"}}>Disposition
     <select className="input" aria-label="Disposition" value={arrangement} onChange={e=>setArrangement(e.target.value as Arrangement)}>
      <option value="standard">Standard</option><option value="compact">Compacte</option>
     </select>
    </label>
    <label style={{display:"grid",gap:6,flex:"1 1 130px"}}>Période des flux<select className="input" value={period} onChange={e=>setPeriod(Number(e.target.value) as 3|6|12)}><option value={3}>3 derniers mois</option><option value={6}>6 derniers mois</option><option value={12}>12 derniers mois</option></select></label>
    <button className="btn" type="button" onClick={()=>{setPeriod(6);setChartTypes({activity:"bar",aging:"horizontal",cash:"donut",debts:"stacked",commercial:"bar"});setMode("mixed");setArrangement("standard");setSelected(scopedInitial);setOrder(scopedInitial);setSizes({});setGraphOrder(["activity","aging","cash","commercial","debts"])}}>Réinitialiser la vue</button>
   </div>
   <div className="magnisa-dashboard-customize" style={{marginTop:14}}><div className="magnisa-dashboard-customize-title">Personnaliser les indicateurs ({selected.length}/{items.length})</div>
    
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:8}}>
     {order.map(id=>{const item=items.find(x=>x.id===id);if(!item)return null;return <div key={id} style={{display:"flex",gap:8,alignItems:"center",padding:"8px",border:"1px solid var(--border, #ddd)",borderRadius:8}}>
      <label style={{display:"flex",gap:8,alignItems:"center",flex:1}}><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(old=>e.target.checked?[...old,id]:old.filter(x=>x!==id))}/>{item.label}</label>
      <button type="button" aria-label={"Monter "+item.label} title="Monter" onClick={()=>move(id,-1)}>↑</button>
      <button type="button" aria-label={"Descendre "+item.label} title="Descendre" onClick={()=>move(id,1)}>↓</button>
     </div>})}
    </div>
   </div>
   </div>
  </details>
  
  <style>{`@media(max-width:750px){.magnisa-tile{grid-column:span 12!important}} .magnisa-tile[draggable="true"]{cursor:grab}.magnisa-tile:focus-within{outline-offset:2px}`}</style>
  {showKpi&&(ordered.length?<div className="magnisa-dashboard-kpis" style={{display:"grid",gridTemplateColumns:"repeat(12,minmax(0,1fr))",gap:12,marginBottom:16}}>{ordered.map(item=><div className={`card magnisa-tile magnisa-kpi-card magnisa-kpi-${item.id}`} key={item.id} style={{gridColumn:`span ${widthOf(item.id)}`,minWidth:0}} draggable onDragStart={()=>setDragging("kpi:"+item.id)} onDragEnd={()=>setDragging(null)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();dropCard(item.id,"kpi")}}><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><div className="muted magnisa-kpi-label">{item.label}</div>{resizeControl(item.id)}</div><div className="metric magnisa-kpi-value" style={{overflowWrap:"anywhere"}}>{item.amount !== undefined ? <DisplayAmount amount={item.amount} sourceCurrency={currency}/> : <AnimatedValue value={item.value ?? "-"}/>}</div><div className="magnisa-kpi-foot">{item.id==="receivables"||item.id==="overdue"||item.id==="overdue_amount"?<Link className="magnisa-kpi-link" href={item.id==="receivables"?"/factures?filtre=unpaid":"/factures?filtre=overdue"}>Voir les factures <span aria-hidden="true">↗</span></Link>:<span>Position enregistrée</span>}<span className="magnisa-kpi-spark" aria-hidden="true"/></div></div>)}</div>:<div className="card muted">Aucun indicateur KPI sélectionné.</div>)}
  {showCharts&&<div className="section magnisa-dashboard-charts" style={{display:"grid",gridTemplateColumns:"repeat(12,minmax(0,1fr))",gap:12}}>
   {graphOrder.map(id=>{
    const available=new Set(items.map(item=>item.id));
    const active=id==="activity"?["revenue","receipts","expenses"].some(x=>available.has(x)&&selected.includes(x)):id==="aging"?available.has("receivables")&&selected.includes("receivables"):id==="cash"?available.has("cash")&&selected.includes("cash"):id==="debts"?available.has("debts")&&selected.includes("debts"):["overdue","overdue_amount","quotes"].some(x=>available.has(x)&&selected.includes(x));
    if(!active)return null;
    return <div key={id} className="card magnisa-tile magnisa-chart-card" style={{gridColumn:`span ${sizes[id]===2?12:6}`,minWidth:0}} draggable onDragStart={()=>setDragging("chart:"+id)} onDragEnd={()=>setDragging(null)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();dropCard(id,"chart")}}>
     <div className="magnisa-chart-tools" style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}>{id!=="commercial"&&<label style={{display:"flex",alignItems:"center",gap:6,fontSize:12}}>Graphique<select aria-label={"Type de graphique "+id} className="input" value={chartTypes[id]||"bar"} onChange={e=>setChartTypes(old=>({...old,[id]:e.target.value as VisualizationType}))}>{chartOptions.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>}{resizeControl(id)}</div>
     {id==="activity"&&<><h2>Activité - {period} derniers mois</h2><p className="muted">Montants sur la période : chiffre d'affaires facturé, encaissements confirmés et charges enregistrées.</p><FinanceChart labels={windowMonths.map(m=>m.label)} type={chartTypes[id]||"bar"} unit={currency} series={[{key:"revenue",name:"CA facturé"},{key:"receipts",name:"Encaissements"},{key:"expenses",name:"Charges"}].filter(s=>selected.includes(s.key)).map(s=>({name:s.name,values:windowMonths.map(m=>m[s.key as "revenue"|"receipts"|"expenses"])}))}/></>}
     {id==="aging"&&<><h2>Ancienneté des créances</h2><p className="muted">Montants restant dus à ce jour, non filtrés par date de facture.</p><FinanceChart labels={age.map(x=>x.label)} series={[{name:"Créances",values:age.map(x=>x.value)}]} type={chartTypes[id]||"horizontal"} unit={currency}/></>}
     {id==="cash"&&<><h2>Trésorerie par compte</h2><p className="muted">Soldes actuels en {currency}, hors comptes d'autres devises. {mixedCurrencyAccounts?"Certains comptes en devise différente sont exclus.":""}</p><FinanceChart labels={cashByType.map(x=>x.label)} series={[{name:"Solde",values:cashByType.map(x=>x.value)}]} type={chartTypes[id]||"donut"} unit={currency}/></>}
     {id==="debts"&&<><h2>Dettes et engagements</h2><p className="muted">Même méthode de calcul que le module Dettes et engagements. Les créances sur les associés ne sont pas compensées.</p><FinanceChart labels={debtBreakdown.map(x=>x.label)} series={[{name:"Montant dû",values:debtBreakdown.map(x=>x.value)}]} type={chartTypes[id]||"stacked"} unit={currency}/></>}
     {id==="commercial"&&<><h2>Suivi commercial</h2>{items.filter(x=>["overdue","overdue_amount","quotes"].includes(x.id)&&selected.includes(x.id)).map(x=><div key={x.id} style={{display:"flex",justifyContent:"space-between",gap:12,marginTop:12}}><span>{x.label}</span><strong>{x.value}</strong></div>)}<p className="muted">Indicateurs de stock : ne pas les additionner aux montants financiers.</p></>}
    </div>
   })}
   {!selected.length&&<div className="card muted" style={{gridColumn:"span 12"}}>Sélectionne au moins un indicateur pour afficher les graphiques.</div>}
  </div>}
 </div>
}
