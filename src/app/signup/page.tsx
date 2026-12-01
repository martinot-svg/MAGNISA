"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signUp } from "@/server/actions/auth";
import { BrandMark } from "@/components/brand-mark";
import type { LocalitySuggestion } from "@/lib/geo/madagascar-localities";
import { REGISTRATION_REGIONS, generateUsername, normalizeUsername } from "@/lib/auth/magnisa-identity";
import { getSignupPhoneDialCode, getSignupPhoneCountry, getSignupPhonePrefixes, SIGNUP_PHONE_COUNTRIES } from "@/lib/auth/phone";

export default function Signup() {
  const router = useRouter();
  const [state, action, pending] = useActionState<any, FormData>(async (_: any, data: FormData) => signUp(data), {});
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phonePrefix, setPhonePrefix] = useState("32");
  const [phoneNational, setPhoneNational] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const identityFieldsRef = useRef<HTMLFieldSetElement>(null);
  const [username, setUsername] = useState("");
  const [customized, setCustomized] = useState(false);
  const [residenceCountry, setResidenceCountry] = useState("MG");
  const [phoneCountry, setPhoneCountry] = useState("MG");
  const [residenceCountryOptions, setResidenceCountryOptions] = useState(() => SIGNUP_PHONE_COUNTRIES.map(item => ({
    iso2: item.iso2, dialCode: item.dialCode,
    name: new Intl.DisplayNames(["fr"], { type: "region" }).of(item.iso2) || item.iso2,
  })));
  const [residenceCountryQuery, setResidenceCountryQuery] = useState("");
  const [residenceCountryOpen, setResidenceCountryOpen] = useState(false);
  const [region, setRegion] = useState("");
  const [regionQuery, setRegionQuery] = useState("");
  const [regionOpen, setRegionOpen] = useState(false);
  const [regionOptions, setRegionOptions] = useState<Array<{ code: string; name: string }>>([]);
  const [manualRegion, setManualRegion] = useState(false);
  const [locality, setLocality] = useState("");
  const [localityQuery, setLocalityQuery] = useState("");
  const [localityOpen, setLocalityOpen] = useState(false);
  const [localityRef, setLocalityRef] = useState("");
  const [suggestions, setSuggestions] = useState<LocalitySuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const phoneCountryNames = new Intl.DisplayNames(["fr"], { type: "region" });
  const residenceCountryNames = new Intl.DisplayNames(["fr"], { type: "region" });
  const phoneCountryOptions = SIGNUP_PHONE_COUNTRIES.map(item => ({
    ...item,
    name: phoneCountryNames.of(item.iso2) || item.iso2,
  })).sort((a, b) => a.iso2 === "MG" ? -1 : b.iso2 === "MG" ? 1 : a.name.localeCompare(b.name, "fr"));
  const residenceQuery = residenceCountryQuery.trim().toLocaleLowerCase("fr");
  const residenceQueryDigits = residenceQuery.replace(/\D/g, "");
  const filteredResidenceCountries = residenceCountryOptions.filter(item =>
    !residenceQuery || item.name.toLocaleLowerCase("fr").includes(residenceQuery) ||
    item.iso2.toLowerCase().includes(residenceQuery) ||
    (residenceQueryDigits.length > 0 && item.dialCode.includes(residenceQueryDigits)) ||
    ("+" + item.dialCode).includes(residenceQuery)
  );
  const selectedResidenceCountryName = residenceCountryNames.of(residenceCountry) || residenceCountry;
  const localityOptions = suggestions.filter(item => item.type === "city" || item.type === "commune");
  const selectedResidenceRegionName = residenceCountry === "MG"
    ? REGISTRATION_REGIONS.find(item => item.code === region)?.name || ""
    : region.trim();
  const selectedPhoneCountry = getSignupPhoneCountry(phoneCountry);
  const nationalLengthOptions = selectedPhoneCountry?.mobileLengths || [];
  const phonePrefixOptions = getSignupPhonePrefixes(phoneCountry);
  const remainingMobileLengths = nationalLengthOptions
    .filter(length => length > phonePrefix.length)
    .map(length => length - phonePrefix.length);
  const nationalMinLength = remainingMobileLengths.length ? Math.min(...remainingMobileLengths) : 4;
  const nationalMaxLength = remainingMobileLengths.length ? Math.max(...remainingMobileLengths) : 14;
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/geography?kind=countries", { signal: controller.signal })
      .then(response => response.ok ? response.json() : { results: [] })
      .then(payload => {
        if (!controller.signal.aborted && Array.isArray(payload.results) && payload.results.length) {
          setResidenceCountryOptions(payload.results.map((item: { code: string; name: string }) => ({
            iso2: item.code, name: item.name, dialCode: getSignupPhoneCountry(item.code)?.dialCode || "",
          })));
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (residenceCountry === "MG") {
      setRegionOptions(REGISTRATION_REGIONS.map(item => ({ code: item.code, name: item.name })));
      setManualRegion(false);
      return;
    }
    const controller = new AbortController();
    setRegionOptions([]);
    fetch(`/api/geography?kind=regions&country=${encodeURIComponent(residenceCountry)}`, { signal: controller.signal })
      .then((response): Promise<{ results: Array<{ code: string; name: string }>; coverage: boolean }> =>
        response.ok ? response.json() : Promise.resolve({ results: [], coverage: false }))
      .then(payload => {
        if (!controller.signal.aborted) {
          const options = Array.isArray(payload.results) ? payload.results : [];
          setRegionOptions(options);
          setManualRegion(options.length === 0);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setRegionOptions([]); });
    return () => controller.abort();
  }, [residenceCountry]);

  useEffect(() => {
    if (!regionOptions.length || !region) return;
    if (!regionOptions.some(item => item.code === region)) setManualRegion(true);
  }, [regionOptions, region]);

  useEffect(() => {
    // La liste s'ouvre dès le focus. On ne déclenche la recherche que si une
    // région est sélectionnée et que la requête n'est pas un unique caractère
    // (trop bruité côté API).
    if (!localityOpen || !region || localityQuery.trim().length === 1) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timeout = setTimeout(() => {
      const endpoint = residenceCountry === "MG" ? "/api/localities/suggest" : "/api/geography";
      const q = new URLSearchParams(residenceCountry === "MG"
        ? { region, q: localityQuery.trim() }
        : { kind: "cities", country: residenceCountry, region, q: localityQuery.trim() });
      fetch(`${endpoint}?${q}`, { signal: controller.signal })
        .then(response => response.ok ? response.json() : { results: [] as LocalitySuggestion[] })
        .then(payload => { if (!controller.signal.aborted) setSuggestions(Array.isArray(payload.results) ? payload.results : []); })
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 200);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [residenceCountry, region, localityOpen, localityQuery]);
  useEffect(() => {
    if (state?.email) router.push(`/verify-email?email=${encodeURIComponent(state.email)}`);
  }, [state, router]);
  useEffect(() => {
    if (!customized) setUsername(generateUsername(firstName, lastName));
  }, [firstName, lastName, customized]);

  return (
    <main className="auth authPremium">
      <BrandMark />
      <div>
        <p className="eyebrow">{step === 1 ? "Étape 1 sur 2 · Vos informations" : "Étape 2 sur 2 · Sécuriser votre compte"}</p>
        <h1>{step === 1 ? "Bienvenue sur MAGNISA" : "Sécuriser votre compte"}</h1>
        <p className="muted">{step === 1
          ? "Créez votre compte personnel unique. Vos informations d'inscription restent confidentielles."
          : "Choisissez un mot de passe d'au moins 10 caractères pour protéger votre compte."}</p>
      </div>
      <form action={action} className="form" onSubmit={event => {
        if (step === 1) {
          event.preventDefault();
          const invalidField = identityFieldsRef.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(":invalid");
          if (invalidField) invalidField.reportValidity();
          else setStep(2);
        }
      }}>
        <fieldset ref={identityFieldsRef} hidden={step !== 1} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className="signup-grid">
        <div className="field">
          <label htmlFor="signup-last-name">Nom</label>
          <input id="signup-last-name" name="last_name" required maxLength={60} autoComplete="family-name"
            placeholder="Miranto" value={lastName} onChange={e => setLastName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="signup-first-name">Prénoms</label>
          <input id="signup-first-name" name="first_name" required maxLength={60} autoComplete="given-name"
            placeholder="Mandelo" value={firstName} onChange={e => setFirstName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="signup-username">Nom d'utilisateur MAGNISA</label>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <span aria-hidden="true" style={{ fontWeight:700 }}>@</span>
            <input id="signup-username" name="username" required minLength={3} maxLength={10}
              pattern="[a-z]{3,10}" autoCapitalize="none" autoComplete="username" spellCheck={false}
              placeholder="nomutilisateur" aria-describedby="username-help" value={username}
              onChange={e => {
                const clean = normalizeUsername(e.target.value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z]/g,"").slice(0,10);
                setCustomized(true);
                setUsername(clean);
              }}
              style={{ width:"100%" }} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="signup-birth-date">Date de naissance</label>
          <input id="signup-birth-date" name="birth_date" type="date" required max={new Date().toISOString().slice(0,10)} autoComplete="bday" />
        </div>
        <div className="signup-country-phone-row">
        <div className="field signup-residence-country-field">
          <label htmlFor="signup-residence-country-display">Pays de résidence</label>
          <input type="hidden" name="residence_country_iso2" value={residenceCountry} />
          <input type="hidden" name="residence_country_name" value={selectedResidenceCountryName} />
          <input type="hidden" name="phone_country" value={phoneCountry} />
          <div className="signup-country-picker">
            <img className="signup-country-selected-flag" src={`https://flagcdn.com/${residenceCountry.toLowerCase()}.svg`} alt="" aria-hidden="true" width="24" height="18" />
            <input type="text" id="signup-residence-country-display" className="signup-country-trigger"
              required readOnly aria-haspopup="listbox" aria-expanded={residenceCountryOpen}
              aria-controls="signup-country-options"
              value={selectedResidenceCountryName}
              onClick={() => { setResidenceCountryOpen(open => !open); setResidenceCountryQuery(""); }}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
                  event.preventDefault(); setResidenceCountryOpen(true); setResidenceCountryQuery("");
                }
              }} />
            {residenceCountryOpen && <div className="signup-country-menu">
              <input type="search" autoFocus aria-label="Rechercher un pays" placeholder="Rechercher un pays ou un indicatif…"
                value={residenceCountryQuery} onChange={e => setResidenceCountryQuery(e.target.value)}
                onKeyDown={event => { if (event.key === "Escape") setResidenceCountryOpen(false); }} />
              <div id="signup-country-options" role="listbox" aria-label="Pays disponibles" className="signup-country-options">
                {filteredResidenceCountries.map(item => <button type="button" role="option"
                  aria-selected={item.iso2 === residenceCountry} key={item.iso2}
                  onClick={() => {
                    const country = item.iso2;
                    setResidenceCountry(country); setManualRegion(false); setRegion(""); setLocality(""); setLocalityRef(""); setLocalityQuery(""); setLocalityOpen(false);
                    setSuggestions([]); setResidenceCountryQuery(""); setResidenceCountryOpen(false);
                  }}>
                  <img className="signup-country-option-flag" src={`https://flagcdn.com/${item.iso2.toLowerCase()}.svg`} alt="" aria-hidden="true" width="20" height="15" /><span>{item.name}</span>
                </button>)}
                {filteredResidenceCountries.length === 0 && <p className="signup-country-empty">Aucun pays trouvé.</p>}
              </div>
            </div>}
          </div>
        </div>
        <div className="field signup-phone-field">
          <label htmlFor="signup-phone-national">Téléphone mobile</label>
          <div className="signup-phone-row signup-phone-row-synced">
            <div className="signup-phone-dial-code">
              <span className="signup-phone-field-label">Pays du numéro</span>
              <select aria-label="Pays du numéro mobile" value={phoneCountry} onChange={e => {
                const nextCountry = e.target.value; setPhoneCountry(nextCountry);
                setPhonePrefix(getSignupPhonePrefixes(nextCountry)[0] || ""); setPhoneNational("");
              }}>
                {phoneCountryOptions.map(item => <option key={item.iso2} value={item.iso2}>{item.name} (+{item.dialCode})</option>)}
              </select>
              <output aria-live="polite" aria-label="Indicatif international">+{getSignupPhoneDialCode(phoneCountry)}</output>
            </div>
            <div className="signup-phone-prefix">
              <span className="signup-phone-field-label">Préfixe</span>
              <select id="signup-phone-prefix" name="phone_prefix" aria-label="Préfixe" value={phonePrefix}
                onChange={e => { setPhonePrefix(e.target.value); setPhoneNational(""); }} required={phonePrefixOptions.length > 0}
                disabled={phonePrefixOptions.length === 0}>
                {phonePrefixOptions.map(prefix => <option key={prefix} value={prefix}>
                  {phoneCountry === "MG" ? `0${prefix}` : prefix}
                </option>)}
                {phonePrefixOptions.length === 0 && <option value="">{selectedPhoneCountry?.dialCode === "1" ? "Aucun préfixe mobile distinct" : "—"}</option>}
              </select>
            </div>
            {phonePrefixOptions.length === 0 && <input type="hidden" name="phone_prefix" value="" />}
            <div className="signup-phone-national">
              <span className="signup-phone-field-label">Numéro national</span>
              <input id="signup-phone-national" name="phone_national" type="tel" inputMode="numeric"
                autoComplete="tel-national" required={Boolean(selectedPhoneCountry?.mobilePattern)} disabled={!selectedPhoneCountry?.mobilePattern}
                value={phoneNational}
                onChange={e => { const value = e.target.value; setPhoneNational(/^[0-9]*$/.test(value) ? value.slice(0, nationalMaxLength) : ""); }}
                minLength={nationalMinLength} maxLength={nationalMaxLength} pattern="[0-9]*"
                placeholder={phonePrefixOptions.length > 0 ? "Numéro après le préfixe sélectionné" : "Saisissez le numéro mobile national complet"}
                aria-label={phonePrefixOptions.length > 0 ? "Numéro national après le préfixe mobile" : "Numéro mobile national complet"} />
            </div>
          </div>
          {selectedPhoneCountry?.dialCode === "1" && <small role="status">Ce pays utilise le plan nord-américain : les numéros mobiles et fixes ne disposent pas de préfixes nationaux distincts. Saisissez le numéro national complet.</small>}
          {!selectedPhoneCountry?.mobilePattern && <small role="status">Les règles de numérotation mobile ne sont pas publiées pour ce territoire dans le référentiel actuel.</small>}
        </div>
        </div>
        <div className="signup-residence-grid">
        <div className="field">
          <label htmlFor="signup-region">Région / Province / État de résidence</label>
          {(residenceCountry === "MG" || regionOptions.length > 0) && !manualRegion ? (
            <>
              {residenceCountry === "MG" && <input type="hidden" name="residence_region_code" value={region} />}
              <input type="hidden" name="residence_region_name" value={selectedResidenceRegionName} />
              <div className="signup-country-picker">
                <input type="text" id="signup-region" className="signup-country-trigger" required readOnly
                  aria-haspopup="listbox" aria-expanded={regionOpen} aria-controls="signup-region-options"
                  value={regionOptions.find(item => item.code === region)?.name || ""}
                  placeholder="Sélectionner une région"
                  onClick={() => { setRegionOpen(open => !open); setRegionQuery(""); }}
                  onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
                      event.preventDefault(); setRegionOpen(true); setRegionQuery("");
                    }
                  }} />
                {regionOpen && <div className="signup-country-menu">
                  <input type="search" autoFocus aria-label="Rechercher une région" placeholder="Rechercher une région…"
                    value={regionQuery} onChange={e => setRegionQuery(e.target.value)}
                    onKeyDown={event => { if (event.key === "Escape") setRegionOpen(false); }} />
                  <div id="signup-region-options" role="listbox" aria-label="Régions disponibles" className="signup-country-options">
                    {regionOptions.filter(item => !regionQuery.trim() ||
                      item.name.toLocaleLowerCase("fr").includes(regionQuery.trim().toLocaleLowerCase("fr")))
                      .map(item => <button type="button" role="option" aria-selected={item.code === region}
                        key={item.code} onClick={() => {
                          setRegion(item.code); setManualRegion(false); setLocality(""); setLocalityRef(""); setLocalityQuery(""); setLocalityOpen(false); setSuggestions([]);
                          setRegionQuery(""); setRegionOpen(false);
                        }}>{item.name}</button>)}
                  </div>
                  <button type="button" onClick={() => { setManualRegion(true); setRegionOpen(false); setRegion(""); setLocality(""); setLocalityRef(""); setLocalityQuery(""); setLocalityOpen(false); setSuggestions([]); }}>
                    Saisir une autre région
                  </button>
                </div>}
              </div>
            </>
          ) : (
            <>
              <input id="signup-region" name="residence_region_name" required minLength={1} maxLength={120}
                autoComplete="address-level1" value={region} onChange={e => {
                  setRegion(e.target.value); setLocality(""); setLocalityRef(""); setLocalityQuery(""); setLocalityOpen(false); setSuggestions([]);
                }} placeholder="Saisir votre région, province ou État" />
              {regionOptions.length > 0 && <button type="button" onClick={() => { setManualRegion(false); setRegion(""); }}>
                Choisir dans la liste
              </button>}
            </>
          )}
        </div>
        <div className="field signup-locality-field">
          <label htmlFor="signup-locality">Ville / Commune</label>
          <div className="signup-country-picker">
          <input id="signup-locality" className="signup-country-trigger" type="text" required
            name="residence_locality_name" minLength={2} maxLength={160} autoComplete="address-level2"
            value={locality}
            onFocus={() => { setLocalityOpen(true); setLocalityQuery(locality); }}
            onChange={event => {
              const value = event.target.value;
              setLocality(value);
              setLocalityQuery(value);
              setLocalityRef("");
              setLocalityOpen(true);
            }}
            onKeyDown={event => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setLocalityOpen(true);
                setLocalityQuery(locality);
              }
              if (event.key === "Escape") setLocalityOpen(false);
            }}
            placeholder="Saisir ou rechercher une ville / commune"
            aria-haspopup="listbox" aria-expanded={localityOpen} aria-controls="locality-suggestions" />
          <input type="hidden" name="residence_locality_ref" value={localityRef} />
          {localityOpen && <div className="signup-country-menu signup-locality-menu">
            <input type="search" aria-label="Rechercher une ville ou une commune"
              placeholder="Rechercher une ville ou une commune…"
              value={localityQuery}
              onChange={event => {
                setLocalityQuery(event.target.value);
                setLocality(event.target.value);
                setLocalityRef("");
              }}
              onKeyDown={event => { if (event.key === "Escape") setLocalityOpen(false); }} />
            {searching && <small role="status">Recherche de villes et communes…</small>}
            <div id="locality-suggestions" role="listbox" aria-label="Villes et communes disponibles"
              className="signup-country-options">
              {localityOptions.map(item => <button type="button" role="option"
                aria-selected={item.ref === localityRef} key={item.ref}
                onClick={() => {
                  setLocality(item.name);
                  setLocalityRef(item.ref);
                  setSuggestions([]);
                  setLocalityQuery("");
                  setLocalityOpen(false);
                }}>
                <strong>{item.name}</strong>
                <span>{item.type === "city" ? "Ville" : "Commune"} · {item.commune} · {item.district}</span>
              </button>)}
              {!searching && localityQuery.trim().length === 0 && localityOptions.length > 0 &&
                <p className="signup-country-empty">Suggestions disponibles · commencez à saisir pour affiner.</p>}
              {!searching && localityOptions.length === 0 &&
                <p className="signup-country-empty">Aucune ville ou commune trouvée pour cette région.</p>}
              {!searching && localityQuery.trim().length >= 2 && (
                <button type="button" role="option" aria-selected={!localityRef}
                  onClick={() => {
                    setLocality(localityQuery.trim());
                    setLocalityRef("");
                    setSuggestions([]);
                    setLocalityOpen(false);
                  }}>
                  <strong>Utiliser « {localityQuery.trim()} »</strong>
                  <span>Conserver cette localité dans votre adresse</span>
                </button>
              )}
            </div>
          </div>}
          </div>
        </div>
        </div>
        <div className="field signup-field-full">
          <label htmlFor="signup-email">Adresse e-mail personnelle</label>
          <input id="signup-email" name="email" type="email" required autoComplete="email"
            placeholder="prenom@exemple.com" aria-describedby="signup-email-help" />
        </div>
        <div className="field signup-field-full">
          <label className="signup-majority-label"><input type="checkbox" name="majority_confirmed" value="true" required /> Je confirme que les informations fournies sont exactes et que j’ai au moins 18 ans.</label>
        </div>
        </div>
        </fieldset>
        <fieldset hidden={step !== 2} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className="field">
          <label htmlFor="signup-password">Mot de passe</label>
          <input id="signup-password" name="password" type="password" minLength={10} required autoComplete="new-password" />
        </div>
        <div className="field">
          <label htmlFor="signup-password-confirm">Confirmer le mot de passe</label>
          <input id="signup-password-confirm" name="confirm_password" type="password" minLength={10} required autoComplete="new-password" />
        </div>
        </fieldset>
        {state?.error && <p role="alert" className="error">{state.error}</p>}
        {Array.isArray(state?.suggestions) && state.suggestions.length > 0 &&
          <div className="field" aria-label="Autres noms d'utilisateur disponibles">
            <small>Choisissez une variante pour continuer :</small>
            <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
              {state.suggestions.map((suggestion: string) =>
                <button key={suggestion} type="button" className="button"
                  onClick={() => { setCustomized(true); setUsername(suggestion); }}>
                  @{suggestion}
                </button>)}
            </div>
          </div>}
        {step === 1 ? (
          <button className="button primary" type="button" onClick={() => {
            const invalidField = identityFieldsRef.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(":invalid");
            if (invalidField) invalidField.reportValidity();
            else setStep(2);
          }}>Continuer</button>
        ) : (
          <>
            <button className="button" type="button" onClick={() => setStep(1)}>Retour</button>
            <button className="button primary" type="submit" disabled={pending}>
              {pending ? "Création…" : "Créer mon compte personnel"}
            </button>
          </>
        )}
      </form>
      <p className="muted"><Link href="/login">J'ai déjà un compte</Link></p>
    </main>
  );
}