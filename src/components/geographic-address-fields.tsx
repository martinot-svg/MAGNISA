"use client";

import { useEffect, useRef, useState } from "react";
import { SIGNUP_PHONE_COUNTRIES } from "@/lib/auth/phone";
import { useResidenceCountry } from "@/components/residence-country-context";

type Option = { code: string; name: string };
type Locality = { ref: string; name: string; commune: string; district: string; type: "city" | "commune" | "fokontany" };

export function GeographicAddressFields({
  countryName = "residence_country_iso2",
  regionName = "residence_region_name",
  localityName = "residence_locality_name",
  defaultCountry = "MG",
  countryLocked = false,
  defaultRegion = "",
  defaultLocality = "",
  addressName,
  defaultAddress = "",
  disabled = false,
  onAddressChange,
  onLocalityChange,
  onRegionChange,
}: {
  countryName?: string;
  regionName?: string;
  localityName?: string;
  defaultCountry?: string;
  countryLocked?: boolean;
  defaultRegion?: string;
  defaultLocality?: string;
  /** When set, persist the structured parts into an existing single address column. */
  addressName?: string;
  defaultAddress?: string;
  disabled?: boolean;
  onAddressChange?: (value: string) => void;
  onLocalityChange?: (value: string) => void;
  onRegionChange?: (value: string) => void;
}) {
  const residenceCountry = useResidenceCountry();
  const [localCountry, setLocalCountry] = useState(countryLocked ? "MG" : defaultCountry);
  const country = countryLocked ? "MG" : residenceCountry?.country ?? localCountry;
  const setCountry = residenceCountry?.setCountry ?? setLocalCountry;
  const [region, setRegion] = useState(defaultRegion);
  const regionRef = useRef(defaultRegion);
  regionRef.current = region;
  const [regions, setRegions] = useState<Option[]>([]);
  const [regionQuery, setRegionQuery] = useState("");
  const [manualRegion, setManualRegion] = useState(false);
  const [locality, setLocality] = useState(defaultLocality);
  const [localityQuery, setLocalityQuery] = useState("");
  const [localityOpen, setLocalityOpen] = useState(false);
  const [streetAddress, setStreetAddress] = useState(defaultAddress);
  const [suggestions, setSuggestions] = useState<Locality[]>([]);
  const [loading, setLoading] = useState(false);
  const parsedDefaultAddress = useRef(false);
  const [countries, setCountries] = useState(() => countryLocked
    ? [{ iso2: "MG", name: "Madagascar" }]
    : SIGNUP_PHONE_COUNTRIES.map(item => ({
      iso2: item.iso2, name: new Intl.DisplayNames(["fr"], { type: "region" }).of(item.iso2) || item.iso2,
    })));
  useEffect(() => {
    if (countryLocked) return;
    const controller = new AbortController();
    fetch("/api/geography?kind=countries", { signal: controller.signal })
      .then(response => response.ok ? response.json() : { results: [] })
      .then(data => {
        if (!controller.signal.aborted && Array.isArray(data.results) && data.results.length) {
          setCountries(data.results.map((item: { code: string; name: string }) => ({ iso2: item.code, name: item.name })));
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [countryLocked]);

  const selectedRegionName = regions.find(item => item.code === region)?.name || region;
  useEffect(() => {
    if (parsedDefaultAddress.current || (!addressName && !onAddressChange) || !defaultAddress.trim()) return;
    const parts = defaultAddress.split(",").map(part => part.trim()).filter(Boolean);
    if (parts.length < 3) return;
    const countryPart = parts[parts.length - 1];
    const matchedCountry = countries.find(item =>
      item.name.localeCompare(countryPart, "fr", { sensitivity: "base" }) === 0 ||
      item.iso2.localeCompare(countryPart, "fr", { sensitivity: "base" }) === 0
    );
    if (!matchedCountry || (countryLocked && matchedCountry.iso2 !== "MG")) return;
    parsedDefaultAddress.current = true;
    if (!countryLocked) setCountry(matchedCountry.iso2);
    setRegion(parts[parts.length - 2]);
    setLocality(parts[parts.length - 3]);
    setStreetAddress(parts.slice(0, -3).join(", "));
  }, [addressName, defaultAddress, countries, onAddressChange, countryLocked]);
  const selectedCountryName = countryLocked ? "Madagascar" : countries.find(item => item.iso2 === country)?.name || country;
  const locationParts = locality.trim() || selectedRegionName.trim()
    ? [locality.trim(), selectedRegionName.trim(), selectedCountryName.trim()]
    : [];
  const combinedAddress = [streetAddress.trim(), ...locationParts].filter(Boolean).join(", ");

  useEffect(() => {
    onAddressChange?.(combinedAddress);
  }, [combinedAddress, onAddressChange]);

  useEffect(() => {
    onLocalityChange?.(locality);
  }, [locality, onLocalityChange]);

  useEffect(() => {
    onRegionChange?.(selectedRegionName);
  }, [selectedRegionName, onRegionChange]);

  useEffect(() => {
    const controller = new AbortController();
    setRegions([]);
    fetch("/api/geography?kind=regions&country=" + encodeURIComponent(country), { signal: controller.signal })
      .then(r => r.ok ? r.json() : { results: [] })
      .then(data => {
        if (!controller.signal.aborted) {
          const options = Array.isArray(data.results) ? data.results as Option[] : [];
          setRegions(options);
          const currentRegion = regionRef.current;
          const matched = options.find(item => item.name.toLocaleLowerCase("fr") === currentRegion.toLocaleLowerCase("fr"));
          setManualRegion(options.length === 0 || (!!currentRegion && !options.some(item => item.code === currentRegion) && !matched));
          setRegion(current => options.some(item => item.code === current) ? current :
            options.find(item => item.name.toLocaleLowerCase("fr") === current.toLocaleLowerCase("fr"))?.code || current);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setRegions([]); });
    return () => controller.abort();
  }, [country]);

  useEffect(() => {
    if (!localityOpen || !region) { setSuggestions([]); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      const params = country === "MG"
        ? new URLSearchParams({ region, q: localityQuery.trim() })
        : new URLSearchParams({ kind: "cities", country, region, q: localityQuery.trim() });
      const endpoint = country === "MG" ? "/api/localities/suggest" : "/api/geography";
      fetch(endpoint + "?" + params, { signal: controller.signal })
        .then(r => r.ok ? r.json() : { results: [] })
        .then(data => { if (!controller.signal.aborted) setSuggestions(Array.isArray(data.results) ? data.results : []); })
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [country, region, localityOpen, localityQuery]);

  return <div className="form" onFocusCapture={event => {
    const target = event.target as HTMLElement;
    if (!target.closest(".signup-locality-menu")) setLocalityOpen(false);
  }} onBlurCapture={event => {
    const next = event.relatedTarget as HTMLElement | null;
    if (!next || !event.currentTarget.contains(next)) setLocalityOpen(false);
  }}>
    <div className="field">
      <label htmlFor={addressName ? "geo-address-country" : "geo-country"}>Pays</label>
      {countryLocked ? <>
        <input id={addressName ? "geo-address-country" : "geo-country"} value="Madagascar" readOnly aria-readonly="true" />
        {!addressName && <input type="hidden" name={countryName} value="MG" />}
      </> : <select id={addressName ? "geo-address-country" : "geo-country"} name={addressName ? undefined : countryName} value={country} required disabled={disabled} onChange={e => {
        setCountry(e.target.value); setRegion(""); setRegionQuery(""); setManualRegion(false); setLocality(""); setLocalityQuery(""); setSuggestions([]);
      }}>
        {countries.map(item => <option key={item.iso2} value={item.iso2}>{item.name}</option>)}
      </select>}
    </div>
    <div className="field">
      <label htmlFor={addressName ? "geo-address-region" : "geo-region-choice"}>Région / Province / État</label>
      {!manualRegion && regions.length > 0 && <input id={addressName ? "geo-address-region-filter" : "geo-region-filter"} type="search" aria-label="Filtrer les régions" value={regionQuery} disabled={disabled} onChange={e=>setRegionQuery(e.target.value)}
        placeholder="Filtrer les régions…" />}
      {regions.length > 0 && !manualRegion ? <select id={addressName ? "geo-address-region" : "geo-region-choice"} value={region} required disabled={disabled} onChange={e=>{
        if (e.target.value === "__manual__") { setManualRegion(true); setRegion(""); }
        else { setRegion(e.target.value); setLocality(""); setLocalityQuery(""); setSuggestions([]); }
      }}>
        <option value="">Sélectionner une région</option>
        {regions.filter(item=>!regionQuery || item.name.toLocaleLowerCase("fr").includes(regionQuery.toLocaleLowerCase("fr")))
          .map(item=><option key={item.code} value={item.code}>{item.name}</option>)}
        <option value="__manual__">Autre région / saisir manuellement</option>
      </select> : <div style={{display:"flex",gap:8}}>
        <input id={addressName ? "geo-address-region" : "geo-region-choice"} value={region} required maxLength={120}
          disabled={disabled} placeholder="Saisir la région ou subdivision"
          onChange={e=>{setRegion(e.target.value);setLocality("");setLocalityQuery("");setSuggestions([]);}} />
        {regions.length > 0 && <button type="button" disabled={disabled} onClick={()=>{setManualRegion(false);setRegion("");}}>
          Choisir dans la liste
        </button>}
      </div>}
      {!addressName && <input type="hidden" name={regionName} value={selectedRegionName} />}
    </div>
    <div className="field" style={{ position: "relative", minWidth: 0 }}>
      <label htmlFor={addressName ? "geo-address-locality" : "geo-locality"}>Ville / Localité</label>
      <input id={addressName ? "geo-address-locality" : "geo-locality"} name={addressName ? undefined : localityName} value={locality} required disabled={disabled} minLength={2} maxLength={160}
        placeholder="Saisir ou rechercher une ville"
        onChange={e=>{setLocality(e.target.value);setLocalityQuery(e.target.value);}}
        onFocus={()=>{setLocalityQuery(locality);setLocalityOpen(true);}} />
      {localityOpen && <div className="signup-country-menu signup-locality-menu">
        {loading && <small role="status">Recherche en cours…</small>}
        <div className="signup-country-options">
          {suggestions.map(item=>
            <button type="button" key={item.ref} onClick={()=>{setLocality(item.name);setLocalityQuery("");setLocalityOpen(false);}}>
              <strong>{item.name}</strong><span>{item.district}</span>
            </button>)}
          <button type="button" onClick={()=>{setLocality(localityQuery.trim());setLocalityQuery("");setSuggestions([]);setLocalityOpen(false);}}>
            <strong>Utiliser « {localityQuery.trim()} »</strong>
          </button>
        </div>
      </div>}
    </div>
    {(addressName || onAddressChange) && <>
      <div className="field">
        <label htmlFor="geo-street-address">Adresse / rue / complément</label>
        <textarea id="geo-street-address" value={streetAddress} disabled={disabled} maxLength={500}
          onChange={e=>setStreetAddress(e.target.value)} placeholder="Numéro, rue, quartier, bâtiment…" />
      </div>
      {addressName && <input type="hidden" name={addressName} value={combinedAddress} />}
    </>}
  </div>;
}
