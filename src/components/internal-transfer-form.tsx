"use client";
import { useMemo,useState } from "react";
import { useFormDialogAction } from "@/components/form-dialog";
import { calculateMobileMoneyTransfer, normalizeMobileMoneyOperator, tariffReference } from "@/lib/mobile-money-tariffs";
type Account={id:string;name:string;type:string;details?:unknown};
type Props={accounts:Account[];requestKey:string;action:(fd:FormData)=>void|Promise<void>};

export function InternalTransferForm({accounts,requestKey,action}:Props){
 const dialogAction=useFormDialogAction(action);
 const [source,setSource]=useState("");
 const [destination,setDestination]=useState("");
 const [mode,setMode]=useState<"included"|"added">("included");
 const [amount,setAmount]=useState("");
 const [manualFee,setManualFee]=useState("");
 const [date,setDate]=useState("");
 const [reference,setReference]=useState("");
 const currencyOf=(account:Account|undefined)=>{
  const details=account?.details as Record<string,unknown>|undefined;
  return typeof details?.currency==="string"&&details.currency.trim()?details.currency.toUpperCase():"MGA";
 };
 const src=accounts.find(account=>account.id===source);
 const sourceCurrency=currencyOf(src);
 const compatibleDestinations=accounts.filter(account=>account.id!==source&&currencyOf(account)===sourceCurrency);
 const dst=accounts.find(account=>account.id===destination);
 const destinationCurrency=currencyOf(dst);
 const sameCurrency=!!src&&!!dst&&sourceCurrency===destinationCurrency;
 const categoryOf=(account:Account|undefined)=>{
  const details=account?.details as Record<string,unknown>|undefined;
  const value=details?.account_type;
  return typeof value==="string"?value:undefined;
 };
 const operator=normalizeMobileMoneyOperator(src?.type==="mobile_money"?src.name:dst?.type==="mobile_money"?dst.name:null);
 const n=Number(amount);
 const calculated=useMemo(()=>operator&&src&&dst&&sameCurrency
  ?calculateMobileMoneyTransfer(operator,{type:src.type,name:src.name,category:categoryOf(src)},{type:dst.type,name:dst.name,category:categoryOf(dst)},n,mode)
  :null,[operator,src,dst,sameCurrency,n,mode]);
 const manual=Number(manualFee);
 const fee=operator?(calculated?.fee??(Number.isInteger(manual)&&manual>0?manual:null)):0;
 const validAmount=Number.isFinite(n)&&n>0&&Math.abs(n*100-Math.round(n*100))<1e-7;
 const debit=calculated?.debit??(fee!==null&&validAmount?(mode==="added"?n+fee:n):null);
 const credit=calculated?.credit??(fee!==null&&validAmount?(mode==="added"?n:n-fee):null);
 const supported=!!src&&!!dst&&sameCurrency&&!!debit&&!!credit&&fee!==null&&debit>0&&credit>0;
 const fmt=(value:number,currency:string)=>new Intl.NumberFormat("fr-FR",{style:"currency",currency,maximumFractionDigits:currency==="MGA"?0:2}).format(value);
 const generatedReference=date?"MAG-TRF-"+date.replace(/-/g,"")+"-"+requestKey.replace(/-/g,"").slice(0,8).toUpperCase():"";

 return <form action={dialogAction} className="card form">
  <h3>Enregistrer un débit confirmé</h3>
  <input type="hidden" name="request_key" value={requestKey}/>
  <div className="field">
   <label>Compte source</label>
   <select name="source" value={source} onChange={event=>{setSource(event.target.value);setDestination("");setManualFee("");}} required>
    <option value="">Sélectionner</option>
    {accounts.map(account=><option key={account.id} value={account.id}>{account.name} ({account.type} · {currencyOf(account)}{account.type==="mobile_money"?" · "+(categoryOf(account)==="personal"?"Particulier":categoryOf(account)==="business"?"Entreprise":categoryOf(account)==="merchant"?"Marchand":"Catégorie à définir"):""})</option>)}
   </select>
  </div>
  <div className="field">
   <label>Compte destinataire — même devise obligatoire</label>
   <select name="destination" value={destination} onChange={event=>{setDestination(event.target.value);setManualFee("");}} required disabled={!src}>
    <option value="">Sélectionner</option>
    {compatibleDestinations.map(account=><option key={account.id} value={account.id}>{account.name} ({account.type} · {currencyOf(account)})</option>)}
   </select>
   {src&&compatibleDestinations.length===0&&<p className="muted">Aucun compte destinataire actif disponible en {sourceCurrency}.</p>}
  </div>
  {src&&<p className="muted">Les transferts entre devises différentes sont bloqués tant qu'un taux de change documenté n'est pas intégré.</p>}
  <div className="field">
   <label>Mode de transfert</label>
   <select name="fee_mode" value={mode} onChange={event=>{setMode(event.target.value as "included"|"added");setManualFee("");}}>
    <option value="included">Montant brut - frais déduits</option>
    <option value="added">Montant net - frais ajoutés</option>
   </select>
  </div>
  <div className="field">
   <label>Montant de référence ({sourceCurrency})</label>
   <input name="reference_amount" type="number" min="0.01" step={sourceCurrency==="MGA"?"1":"0.01"} value={amount} onChange={event=>setAmount(event.target.value)} required/>
  </div>
  <input type="hidden" name="source_debit" value={debit??""}/>
  <input type="hidden" name="destination_credit" value={credit??""}/>
  <input type="hidden" name="operator_fee" value={fee??""}/>
  <div className="card" aria-live="polite">
   <h4>Récapitulatif du transfert</h4>
   {operator&&<p>Opérateur : <strong>{operatorLabel(operator)}</strong></p>}
   <p>Référence tarifaire : <strong>{operator?tariffReference(operator):"Tarif bancaire / caisse non automatisé"}</strong></p>
   <p>Montant : <strong>{validAmount?fmt(n,sourceCurrency):"À renseigner"}</strong></p>
   <p>Frais : <strong>{fee!==null?fmt(fee,sourceCurrency):"À confirmer"}</strong></p>
   <p>Débit source : <strong>{debit?fmt(debit,sourceCurrency):"À confirmer"}</strong></p>
   <p>Crédit destinataire : <strong>{credit?fmt(credit,destinationCurrency):"À confirmer"}</strong></p>
   {operator&&!calculated&&<><p className="error">Le barème disponible ne couvre pas ce parcours ou ce montant. Aucun frais n’est inventé.</p><div className="field"><label>Frais réels {operatorLabel(operator)} (MGA)</label><input type="number" min="1" step="1" value={manualFee} onChange={event=>setManualFee(event.target.value)}/></div></>}
  </div>
  <div className="field">
   <label>Date du débit confirmé</label>
   <input type="date" name="date" value={date} onChange={event=>setDate(event.target.value)} required/>
  </div>
  <div className="field">
   {operator?<><label>Référence réelle du débit (justificatif Mobile Money)</label><input name="reference" value={reference} onChange={event=>setReference(event.target.value)} minLength={2} required/></>:<><label>Référence MAGNISA du débit (générée automatiquement)</label><input value={generatedReference} readOnly/><input type="hidden" name="reference" value={generatedReference}/></>}
  </div>
  <label><input type="checkbox" required/> Je confirme que le débit, le crédit et les frais correspondent au justificatif réel.</label>
  <button type="submit" className="button primary" disabled={!supported||!date||(!!operator&&reference.trim().length<2)}>Enregistrer - placer en transit</button>
 </form>;
}
function operatorLabel(operator:"mvola"|"orange_money"|"airtel_money"){return operator==="mvola"?"MVola":operator==="orange_money"?"Orange Money":"Airtel Money"}
