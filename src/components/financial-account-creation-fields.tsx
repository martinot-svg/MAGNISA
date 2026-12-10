"use client";

import { useState } from "react";
import { ScopedBusinessAddressFields } from "@/components/scoped-business-address-fields";
import styles from "./financial-account-creation-fields.module.css";

type Type = "bank" | "microfinance" | "cash" | "mobile_money" | "cheque_clearing" | "other";
type IconName = Type;

const types: { value: Type; label: string; description: string }[] = [
  { value: "bank", label: "Compte bancaire", description: "Banques et comptes courants" },
  { value: "microfinance", label: "Microfinance", description: "Institutions de microfinance" },
  { value: "cash", label: "Caisse", description: "Espèces et fonds de caisse" },
  { value: "mobile_money", label: "Mobile Money", description: "Portefeuilles mobiles" },
  { value: "cheque_clearing", label: "Chèques", description: "Chèques reçus à encaisser" },
  { value: "other", label: "Autre compte", description: "Autres disponibilités" },
];

const services: Record<string, string> = { MVola: "Yas", "Orange Money": "Orange", "Airtel Money": "Airtel" };
type Institution = { id: string; display_name: string; category: string; verification_status: string };
type InstitutionLocation = { id: string; institution_id: string; branch_name: string; city: string; region: string | null; address: string | null; verification_status: string };

function AccountTypeIcon({ name }: { name: IconName }) {
  const gradientId = `treasury-account-gradient-${name}`;
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" role="img" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--mg-logo-cyan)" />
          <stop offset="35%" stopColor="var(--mg-logo-blue)" />
          <stop offset="58%" stopColor="var(--mg-logo-indigo)" />
          <stop offset="80%" stopColor="var(--mg-logo-violet)" />
          <stop offset="100%" stopColor="var(--mg-logo-magenta)" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradientId})`}>
        {name === "bank" && <path d="M2.5 8.2 12 3l9.5 5.2v1.7h-19V8.2ZM4 11h3v7H4zm6.5 0h3v7h-3zM17 11h3v7h-3zM2.5 19.5h19v2h-19z" />}
        {name === "microfinance" && <><path d="M12 2.4 21 6v5.1c0 5.1-3.4 8.9-9 10.8-5.6-1.9-9-5.7-9-10.8V6l9-3.6Z" /><path d="M12 6.2v10.9m-4.1-6.8H16m-7.2 4.1h6.4" fill="none" stroke="var(--mg-bg-surface)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></>}
        {name === "cash" && <><path d="M3.2 5.1h17.6c.9 0 1.7.8 1.7 1.7v11.4c0 .9-.8 1.7-1.7 1.7H3.2c-.9 0-1.7-.8-1.7-1.7V6.8c0-.9.8-1.7 1.7-1.7Z" /><path d="M2 8.2h20v7.6H2z" opacity=".55" /><circle cx="12" cy="12" r="3.2" fill="var(--mg-bg-surface)" /><path d="M12 10.1v3.8m1.2-2.9c-.3-.5-.7-.7-1.2-.7-.7 0-1.2.4-1.2.9 0 1.3 2.4.6 2.4 1.8 0 .5-.5.9-1.2.9-.5 0-1-.2-1.3-.7" fill="none" stroke="url(#${gradientId})" strokeWidth="1" strokeLinecap="round" /></>}
        {name === "mobile_money" && <><rect x="6.1" y="1.8" width="11.8" height="20.4" rx="2.3" /><rect x="8.1" y="4.2" width="7.8" height="13.2" rx="1" fill="var(--mg-bg-surface)" /><circle cx="12" cy="19.3" r=".9" fill="var(--mg-bg-surface)" /><path d="m9.7 10.7 1.5 1.5 3.2-3.2" fill="none" stroke="url(#${gradientId})" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></>}
        {name === "cheque_clearing" && <><path d="M4 2.5h11l5 5v14H4z" /><path d="M15 2.5v5h5M7 11h10M7 14.5h10M7 18h6" fill="none" stroke="var(--mg-bg-surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></>}
        {name === "other" && <><path d="M5 2.5h9.8L19 6.7v14.8H5c-1 0-1.8-.8-1.8-1.8V4.3c0-1 .8-1.8 1.8-1.8Z" /><path d="M14.8 2.5v4.2H19M8 10.5h8M8 13.5h4" fill="none" stroke="var(--mg-bg-surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><path d="M16.5 15.3v5m-2.5-2.5h5" fill="none" stroke="var(--mg-bg-surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></>}
      </g>
    </svg>
  );
}

export function FinancialAccountCreationFields({ institutions = [], locations = [] }: { institutions?: Institution[]; locations?: InstitutionLocation[] }) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState<Type>("bank");
  const [service, setService] = useState("MVola");
  const [institutionId, setInstitutionId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [bankType, setBankType] = useState("");
  const [branch, setBranch] = useState("");
  const [cashType, setCashType] = useState("");
  const [category, setCategory] = useState("");
  const [phone, setPhone] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [holder, setHolder] = useState("");
  const [name, setName] = useState("");
  const [responsible, setResponsible] = useState("");
  const [otherBank, setOtherBank] = useState("");
  const [currency, setCurrency] = useState("MGA");
  const accountKind = type === "microfinance" ? "microfinance" : "bank";
  const isInstitutionAccount = type === "bank" || type === "microfinance";
  const selectedInstitution = institutions.find(item => item.id === institutionId);
  const selectedLocation = locations.find(item => item.id === locationId && item.institution_id === institutionId);
  const institutionLocations = locations.filter(item => item.institution_id === institutionId);
  const valid = type==="mobile_money"
    ? /^\+261\d{9}$/.test(phone.replace(/[ .-]/g, "")) && !!category
    : isInstitutionAccount
      ? !!institutionId && (institutionId !== "manual" || !!otherBank.trim()) && !!bankType && !!holder.trim() && !!accountNumber.trim()
        && (institutionId === "manual" || selectedInstitution?.category === accountKind)
      : type === "cash"
        ? !!name.trim() && !!cashType && !!responsible.trim()
        : type === "cheque_clearing"
          ? !!name.trim()
          : name.trim().length >= 2;

  return <div className="form">
    <p className="muted">Étape {page} sur 2 : {page === 1 ? "Choisir le type de compte" : "Informations du compte"}</p>
    <div className={styles.progress} aria-hidden="true">
      <span className={styles.progressActive} />
      <span className={page === 2 ? styles.progressActive : styles.progressIdle} />
    </div>
    {page === 1 ? <>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Type de compte de trésorerie *</legend>
        <div className={styles.grid} role="radiogroup" aria-label="Type de compte de trésorerie">
          {types.map(item => (
            <label key={item.value} className={styles.card}>
              <input
                className={styles.radio}
                type="radio"
                name="account_type_selection"
                value={item.value}
                checked={type === item.value}
                onChange={() => {
                  setType(item.value);
                  setInstitutionId("");
                  setLocationId("");
                  setBranch("");
                }}
              />
              <span className={styles.iconWrap}><AccountTypeIcon name={item.value} /></span>
              <span className={styles.copy}>
                <span className={styles.title}>{item.label}</span>
                <span className={styles.description}>{item.description}</span>
              </span>
              <span className={styles.selectedMark} aria-hidden="true" />
            </label>
          ))}
        </div>
      </fieldset>
      <button type="button" className="button primary" onClick={() => setPage(2)}>Continuer →</button>
    </> : <>
      <input type="hidden" name="type" value={type === "microfinance" ? "bank" : type} />
      {isInstitutionAccount && <input type="hidden" name="account_kind" value={accountKind} />}
      <p className="muted">Compte : {types.find(item => item.value === type)?.label}</p>
      {type === "mobile_money" ? <>
        <div className="field"><label htmlFor="mm-service">Nom du compte *</label><select id="mm-service" name="service" value={service} onChange={event => setService(event.target.value)}><option>MVola</option><option>Orange Money</option><option>Airtel Money</option></select></div>
        <div className="field"><label>Opérateur (automatique)</label><input value={services[service]} readOnly aria-label="Opérateur" /><input type="hidden" name="operator" value={services[service]} /></div>
        <div className="field"><label htmlFor="mm-phone">Numéro associé *</label><input id="mm-phone" name="phone" value={phone} onChange={event => setPhone(event.target.value)} placeholder="+261 XX XXX XXX" required /></div>
        <div className="field"><label htmlFor="mm-cat">Type de compte *</label><select id="mm-cat" name="account_category" value={category} onChange={event => setCategory(event.target.value)} required><option value="">Sélectionner</option><option value="personal">Particulier classique</option><option value="business">Entreprise</option><option value="merchant">Marchand</option></select></div>
      </> : isInstitutionAccount ? <>
        <div className="field">
          <label htmlFor="bank-name">{type === "microfinance" ? "Institution de microfinance *" : "Banque *"}</label>
          <select id="bank-name" name="institution_id" value={institutionId} onChange={event => { setInstitutionId(event.target.value); setLocationId(""); setBranch(""); }} required>
            <option value="">Sélectionner</option>
            {institutions.map(item => item.category==="microfinance" ? (type === "microfinance" ? <option key={item.id} value={item.id}>{item.display_name}</option> : null) : item.category==="bank" && type === "bank" ? <option key={item.id} value={item.id}>{item.display_name}</option> : null)}
            <option value="manual">Autre établissement (saisie manuelle)</option>
          </select>
          <small>Référentiel Madagascar. Les fiches marquées « référence » restent à confirmer auprès de l'établissement.</small>
        </div>
        {institutionId==="manual" && <div className="field"><label>Nom de l'établissement *</label><input name="other_bank" value={otherBank} onChange={event => setOtherBank(event.target.value)} required /></div>}
        {institutionId !== "manual" && selectedInstitution && <><input type="hidden" name="institution_category" value={selectedInstitution.category} /><input type="hidden" name="institution_name" value={selectedInstitution.display_name} /></>}
        {institutionId && institutionId !== "manual" && institutionLocations.length > 0 ? <div className="field"><label htmlFor="bank-location">Agence / point de service</label><select id="bank-location" name="location_id" value={locationId} onChange={event => setLocationId(event.target.value)}><option value="">Agence non précisée</option>{institutionLocations.map(item => <option key={item.id} value={item.id}>{item.branch_name} — {item.city}{item.region ? ", " + item.region : ""}</option>)}</select>{selectedLocation?.address && <small>{selectedLocation.address}</small>}</div> : null}
        <div className="field"><label>Type de compte bancaire *</label><select name="bank_type" value={bankType} onChange={event => setBankType(event.target.value)} required><option value="">Sélectionner</option><option value="current">Courant / à vue</option><option value="savings">Épargne</option><option value="term">Dépôt à terme</option><option value="other">Autre</option></select></div>
        <div className="field"><label>Titulaire du compte *</label><input name="holder" value={holder} onChange={event => setHolder(event.target.value)} required /></div>
        <div className="field"><label>Numéro du compte *</label><input name="account_number" value={accountNumber} onChange={event => setAccountNumber(event.target.value)} required /></div>
        {(!institutionId || institutionId === "manual" || institutionLocations.length === 0) && <div className="field"><label>Agence / point de service</label><input name="branch" value={branch} onChange={event => setBranch(event.target.value)} /></div>}
        {selectedLocation && <input type="hidden" name="branch" value={selectedLocation.branch_name} />}
        {selectedLocation && <input type="hidden" name="location_label" value={[selectedLocation.city, selectedLocation.region, selectedLocation.address].filter(Boolean).join(" · ")} />}
        <ScopedBusinessAddressFields addressName="bank_address" defaultCountry="MG" required={false} />
        <div className="field"><label>RIB / IBAN (facultatif)</label><input name="rib" /></div>
      </> : type === "cash" ? <>
        <div className="field"><label>Nom de la caisse *</label><input name="name" value={name} onChange={event => setName(event.target.value)} required /></div>
        <div className="field"><label>Type de caisse *</label><select name="cash_type" value={cashType} onChange={event => setCashType(event.target.value)} required><option value="">Sélectionner</option><option value="main">Principale</option><option value="secondary">Secondaire</option><option value="petty">Petite caisse / menues dépenses</option><option value="sales">Point de vente</option><option value="other">Autre</option></select></div>
        <div className="field"><label>Responsable *</label><input name="responsible" value={responsible} onChange={event => setResponsible(event.target.value)} required /></div>
        <div className="field"><label>Emplacement</label><input name="location" /></div>
      </> : type === "cheque_clearing" ? <>
        <div className="field"><label>Nom du compte *</label><input name="name" value={name} onChange={event => setName(event.target.value)} required /></div>
        <div className="field"><label>Catégorie de suivi *</label><select name="cheque_category" required><option value="clients">Chèques reçus des clients</option><option value="other">Autres chèques reçus</option><option value="all">Tous les chèques à encaisser</option></select></div>
        <div className="field"><label>Responsable du suivi</label><input name="responsible" /></div>
      </> : <>
        <div className="field"><label>Nom du compte *</label><input name="name" value={name} onChange={event => setName(event.target.value)} minLength={2} required /></div>
        <div className="field"><label>Description (facultatif)</label><textarea name="description" rows={2} /></div>
      </>}
      {type === "mobile_money"
        ? <><input type="hidden" name="currency" value="MGA" /><p className="muted">Devise du portefeuille Mobile Money : Ariary (MGA).</p></>
        : <div className="field"><label htmlFor="account-currency">Devise (code ISO 4217) *</label><input id="account-currency" name="currency" value={currency} onChange={event => setCurrency(event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3))} maxLength={3} minLength={3} pattern="[A-Z]{3}" autoCapitalize="characters" spellCheck={false} placeholder="MGA" required /><small>Trois lettres : MGA, EUR, USD, GBP, CAD, CHF… Le MGA reste la devise de référence de l'organisation. Les portefeuilles Mobile Money restent en MGA.</small></div>}
      {type !== "mobile_money" && type !== "other" && <div className="field"><label>Description (facultatif)</label><textarea name="description" rows={2} /></div>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><button className="button" type="button" onClick={() => setPage(1)}>← Retour</button><button className="button primary" type="submit" disabled={!valid}>Créer le compte</button></div>
    </>}
  </div>;
}
