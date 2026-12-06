"use client";
import { useState } from "react";
import { ScopedBusinessAddressFields } from "@/components/scoped-business-address-fields";
type Type = "bank" | "cash" | "mobile_money" | "cheque_clearing";
const types: {value: Type; label:string; description:string}[] = [
 {value:"bank",label:"Banque",description:"Comptes bancaires"},
 {value:"cash",label:"Caisse",description:"Gestion des espèces"},
 {value:"mobile_money",label:"Mobile Money",description:"MVola, Orange Money, Airtel Money"},
 {value:"cheque_clearing",label:"Chèques à encaisser",description:"Chèques reçus en attente"}
];
const services: Record<string,string>={"MVola":"Yas","Orange Money":"Orange","Airtel Money":"Airtel"};
type Institution = {id:string;display_name:string;category:string;verification_status:string};
type InstitutionLocation = {id:string;institution_id:string;branch_name:string;city:string;region:string|null;address:string|null;verification_status:string};
export function FinancialAccountCreationFields({institutions=[],locations=[]}:{institutions?:Institution[];locations?:InstitutionLocation[]}) {
 const [page,setPage]=useState(1);
 const [type,setType]=useState<Type>("bank");
 const [service,setService]=useState("MVola");
 const [institutionId,setInstitutionId]=useState("");
 const [locationId,setLocationId]=useState("");
 const [bankType,setBankType]=useState("");
 const [branch,setBranch]=useState("");
 const [cashType,setCashType]=useState("");
 const [category,setCategory]=useState("");
 const [phone,setPhone]=useState("");
 const [accountNumber,setAccountNumber]=useState("");
 const [holder,setHolder]=useState("");
 const [name,setName]=useState("");
 const [responsible,setResponsible]=useState("");
 const [otherBank,setOtherBank]=useState("");
 const [currency,setCurrency]=useState("MGA");
 const selectedInstitution=institutions.find(item=>item.id===institutionId);
 const selectedLocation=locations.find(item=>item.id===locationId&&item.institution_id===institutionId);
 const institutionLocations=locations.filter(item=>item.institution_id===institutionId);
 const valid= type==="mobile_money" ? /^\+261\d{9}$/.test(phone.replace(/[ .-]/g,""))&&!!category :
 type==="bank" ? !!institutionId&&(institutionId!=="manual"||!!otherBank.trim())&&!!bankType&&!!holder.trim()&&!!accountNumber.trim():
 type==="cash" ? !!name.trim()&&!!cashType&&!!responsible.trim() : !!name.trim();
 return <div className="form">
  <p className="muted">Étape {page} sur 2 : {page===1?"Choisir le type de compte":"Informations du compte"}</p>
  <div style={{display:"flex",gap:6,marginBottom:14}}><span style={{height:5,flex:1,background:"#1478bd",borderRadius:4}}/><span style={{height:5,flex:1,background:page===2?"#1478bd":"#d9dee5",borderRadius:4}}/></div>
  {page===1 ? <>
   <div className="field"><label>Type de compte de trésorerie *</label>
    <div style={{display:"grid",gap:10}}>
    {types.map(t=><label key={t.value} style={{display:"flex",alignItems:"center",gap:12,padding:14,border:"1px solid "+(type===t.value?"#1478bd":"#d9dee5"),borderRadius:10,cursor:"pointer"}}>
     <input type="radio" name="account_type_selection" checked={type===t.value} onChange={()=>setType(t.value)}/>
     <span><strong>{t.label}</strong><small style={{display:"block",opacity:.7}}>{t.description}</small></span>
    </label>)}</div>
   </div>
   <button type="button" className="button primary" onClick={()=>setPage(2)}>Continuer →</button>
  </> : <>
   <input type="hidden" name="type" value={type}/>
   <p className="muted">Compte : {types.find(t=>t.value===type)?.label}</p>
   {type==="mobile_money" ? <>
    <div className="field"><label htmlFor="mm-service">Nom du compte *</label><select id="mm-service" name="service" value={service} onChange={e=>setService(e.target.value)}><option>MVola</option><option>Orange Money</option><option>Airtel Money</option></select></div>
    <div className="field"><label>Opérateur (automatique)</label><input value={services[service]} readOnly aria-label="Opérateur"/><input type="hidden" name="operator" value={services[service]}/></div>
    <div className="field"><label htmlFor="mm-phone">Numéro associé *</label><input id="mm-phone" name="phone" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+261 XX XXX XXX" required/></div>
    <div className="field"><label htmlFor="mm-cat">Type de compte *</label><select id="mm-cat" name="account_category" value={category} onChange={e=>setCategory(e.target.value)} required><option value="">Sélectionner</option><option value="personal">Particulier classique</option><option value="business">Entreprise</option><option value="merchant">Marchand</option></select></div>
   </> : type==="bank" ? <>
    <div className="field"><label htmlFor="bank-name">Banque ou institution de microfinance *</label><select id="bank-name" name="institution_id" value={institutionId} onChange={e=>{setInstitutionId(e.target.value);setLocationId("");setBranch("");}} required><option value="">Sélectionner</option>{institutions.map(item=><option key={item.id} value={item.id}>{item.display_name}{item.category==="microfinance"?" · Microfinance":" · Banque"}</option>)}<option value="manual">Autre établissement (saisie manuelle)</option></select><small>Référentiel Madagascar. Les fiches marquées « référence » restent à confirmer auprès de l'établissement.</small></div>
    {institutionId==="manual"&&<div className="field"><label>Nom de l'établissement *</label><input name="other_bank" value={otherBank} onChange={e=>setOtherBank(e.target.value)} required/></div>}
    {institutionId!=="manual"&&selectedInstitution&&<><input type="hidden" name="institution_category" value={selectedInstitution.category}/><input type="hidden" name="institution_name" value={selectedInstitution.display_name}/></>}
    {institutionId&&institutionId!=="manual"&&institutionLocations.length>0?<div className="field"><label htmlFor="bank-location">Agence / point de service</label><select id="bank-location" name="location_id" value={locationId} onChange={e=>setLocationId(e.target.value)}><option value="">Agence non précisée</option>{institutionLocations.map(item=><option key={item.id} value={item.id}>{item.branch_name} — {item.city}{item.region?", "+item.region:""}</option>)}</select>{selectedLocation?.address&&<small>{selectedLocation.address}</small>}</div>:null}
    <div className="field"><label>Type de compte bancaire *</label><select name="bank_type" value={bankType} onChange={e=>setBankType(e.target.value)} required><option value="">Sélectionner</option><option value="current">Courant / à vue</option><option value="savings">Épargne</option><option value="term">Dépôt à terme</option><option value="other">Autre</option></select></div>
    <div className="field"><label>Titulaire du compte *</label><input name="holder" value={holder} onChange={e=>setHolder(e.target.value)} required/></div>
    <div className="field"><label>Numéro du compte *</label><input name="account_number" value={accountNumber} onChange={e=>setAccountNumber(e.target.value)} required/></div>
    {(!institutionId||institutionId==="manual"||institutionLocations.length===0)&&<div className="field"><label>Agence / point de service</label><input name="branch" value={branch} onChange={e=>setBranch(e.target.value)}/></div>}
    {selectedLocation&&<input type="hidden" name="branch" value={selectedLocation.branch_name}/>}
    {selectedLocation&&<input type="hidden" name="location_label" value={[selectedLocation.city,selectedLocation.region,selectedLocation.address].filter(Boolean).join(" · ")}/>}
    <ScopedBusinessAddressFields addressName="bank_address" defaultCountry="MG" required={false}/>
    <div className="field"><label>RIB / IBAN (facultatif)</label><input name="rib"/></div>
   </> : type==="cash" ? <>
    <div className="field"><label>Nom de la caisse *</label><input name="name" value={name} onChange={e=>setName(e.target.value)} required/></div>
    <div className="field"><label>Type de caisse *</label><select name="cash_type" value={cashType} onChange={e=>setCashType(e.target.value)} required><option value="">Sélectionner</option><option value="main">Principale</option><option value="secondary">Secondaire</option><option value="petty">Petite caisse / menues dépenses</option><option value="sales">Point de vente</option><option value="other">Autre</option></select></div>
    <div className="field"><label>Responsable *</label><input name="responsible" value={responsible} onChange={e=>setResponsible(e.target.value)} required/></div>
    <div className="field"><label>Emplacement</label><input name="location"/></div>
   </> : <>
    <div className="field"><label>Nom du compte *</label><input name="name" value={name} onChange={e=>setName(e.target.value)} required/></div>
    <div className="field"><label>Catégorie de suivi *</label><select name="cheque_category" required><option value="clients">Chèques reçus des clients</option><option value="other">Autres chèques reçus</option><option value="all">Tous les chèques à encaisser</option></select></div>
    <div className="field"><label>Responsable du suivi</label><input name="responsible"/></div>
   </>}
   {type==="mobile_money"
    ? <><input type="hidden" name="currency" value="MGA"/><p className="muted">Devise du portefeuille Mobile Money : Ariary (MGA).</p></>
    : <div className="field"><label htmlFor="account-currency">Devise (code ISO 4217) *</label><input id="account-currency" name="currency" value={currency} onChange={e=>setCurrency(e.target.value.toUpperCase().replace(/[^A-Z]/g,"").slice(0,3))} maxLength={3} minLength={3} pattern="[A-Z]{3}" autoCapitalize="characters" spellCheck={false} placeholder="MGA" required/><small>Trois lettres : MGA, EUR, USD, GBP, CAD, CHF… Le MGA reste la devise de référence de l'organisation. Les portefeuilles Mobile Money restent en MGA.</small></div>}
   {type!=="mobile_money"&&<div className="field"><label>Description (facultatif)</label><textarea name="description" rows={2}/></div>}
   <div style={{display:"flex",gap:10,flexWrap:"wrap"}}><button className="button" type="button" onClick={()=>setPage(1)}>← Retour</button><button className="button primary" type="submit" disabled={!valid}>Créer le compte</button></div>
  </>}
 </div>;
}