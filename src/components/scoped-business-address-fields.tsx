"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useResidenceCountry } from "@/components/residence-country-context";

type GeographyOption = { code: string; name: string };
type LocalityOption = { ref?: string; name: string; commune?: string; district?: string; type?: string };

export function ScopedBusinessAddressFields({
  addressName = "address",
  defaultAddress = "",
  defaultCountry = "MG",
  disabled = false,
  required = true,
}: {
  addressName?: string;
  defaultAddress?: string;
  defaultCountry?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const [countries, setCountries] = useState<GeographyOption[]>([]);
  const [localCountry, setLocalCountry] = useState(defaultCountry);
  const residenceCountry = useResidenceCountry();
  const country = residenceCountry?.country ?? localCountry;
  const setCountry = residenceCountry?.setCountry ?? setLocalCountry;
  const [regions, setRegions] = useState<GeographyOption[]>([]);
  const [region, setRegion] = useState("");
  const [manualRegion, setManualRegion] = useState(false);
  const [locality, setLocality] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [detailedAddress, setDetailedAddress] = useState(defaultAddress);
  const [suggestions, setSuggestions] = useState<LocalityOption[]>([]);
  const [localityOpen, setLocalityOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const parsedDefault = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/geography?kind=countries", { signal: controller.signal })
      .then(response => response.ok ? response.json() : { results: [] })
      .then(data => {
        if (!controller.signal.aborted && Array.isArray(data.results)) {
          setCountries(data.results.map((item: GeographyOption) => item));
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (parsedDefault.current || !defaultAddress.trim() || countries.length === 0) return;
    const segments = defaultAddress.split(" · ").map(part => part.trim()).filter(Boolean);
    const labeled = new Map(segments.map(part => {
      const split = part.indexOf(" : ");
      return split > 0 ? [part.slice(0, split), part.slice(split + 3)] as const : ["", part] as const;
    }));
    const countryValue = labeled.get("Pays");
    const regionValue = labeled.get("Région");
    const localityValue = labeled.get("Ville / Localité");
    const neighborhoodValue = labeled.get("Quartier");
    const detailValue = labeled.get("Adresse détaillée");
    if (countryValue || regionValue || localityValue || neighborhoodValue || detailValue) {
      const match = countries.find(item => item.code === countryValue || item.name.localeCompare(countryValue || "", "fr", { sensitivity: "base" }) === 0);
      if (match) setCountry(match.code);
      if (regionValue) setRegion(regionValue);
      if (localityValue) setLocality(localityValue);
      if (neighborhoodValue) setNeighborhood(neighborhoodValue);
      if (detailValue) setDetailedAddress(detailValue);
      parsedDefault.current = true;
      return;
    }
    const legacy = defaultAddress.split(",").map(part => part.trim()).filter(Boolean);
    if (legacy.length >= 3) {
      const countryPart = legacy[legacy.length - 1];
      const match = countries.find(item => item.code.localeCompare(countryPart, "fr", { sensitivity: "base" }) === 0 ||
        item.name.localeCompare(countryPart, "fr", { sensitivity: "base" }) === 0);
      if (match) {
        setCountry(match.code);
        setRegion(legacy[legacy.length - 2]);
        setLocality(legacy[legacy.length - 3]);
        setDetailedAddress(legacy.slice(0, -3).join(", "));
      }
    }
    parsedDefault.current = true;
  }, [countries, defaultAddress]);

  useEffect(() => {
    if (!region || !regions.length) return;
    const match = regions.find(item => item.code === region || item.name.localeCompare(region, "fr", { sensitivity: "base" }) === 0);
    if (match && match.code !== region) setRegion(match.code);
  }, [regions, region]);

  useEffect(() => {
    const controller = new AbortController();
    setRegions([]);
    fetch("/api/geography?kind=regions&country=" + encodeURIComponent(country), { signal: controller.signal })
      .then(response => response.ok ? response.json() : { results: [] })
      .then(data => {
        if (!controller.signal.aborted) setRegions(Array.isArray(data.results) ? data.results : []);
      })
      .catch(() => { if (!controller.signal.aborted) setRegions([]); });
    return () => controller.abort();
  }, [country]);

  useEffect(() => {
    if (!localityOpen || !region) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      const params = country === "MG"
        ? new URLSearchParams({ region, q: locality })
        : new URLSearchParams({ kind: "cities", country, region, q: locality });
      const endpoint = country === "MG" ? "/api/localities/suggest" : "/api/geography";
      fetch(endpoint + "?" + params, { signal: controller.signal })
        .then(response => response.ok ? response.json() : { results: [] })
        .then(data => {
          if (!controller.signal.aborted) setSuggestions(Array.isArray(data.results) ? data.results : []);
        })
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [country, region, locality, localityOpen]);

  const countryLabel = countries.find(item => item.code === country)?.name || country;
  const regionLabel = regions.find(item => item.code === region)?.name || region;
  const combinedAddress = useMemo(() => {
    const hasAddress = Boolean(regionLabel || locality.trim() || neighborhood.trim() || detailedAddress.trim());
    if (!hasAddress) return "";
    return [
      countryLabel && "Pays : " + countryLabel,
      regionLabel && "Région : " + regionLabel,
      locality.trim() && "Ville / Localité : " + locality.trim(),
      neighborhood.trim() && "Quartier : " + neighborhood.trim(),
      detailedAddress.trim() && "Adresse détaillée : " + detailedAddress.trim(),
    ].filter(Boolean).join(" · ");
  }, [countryLabel, regionLabel, locality, neighborhood, detailedAddress]);

  return (
    <div className="form">
      <div className="field">
        <label htmlFor={addressName + "-country"}>Pays</label>
        <select id={addressName + "-country"} value={country} disabled={disabled} required={required} onChange={event => {
          setCountry(event.target.value); setRegion(""); setManualRegion(false); setLocality(""); setSuggestions([]);
        }}>
          {countries.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={addressName + "-region"}>Région / Province / État</label>
        {regions.length > 0 && !manualRegion ? (
          <select id={addressName + "-region"} value={region} disabled={disabled} required={required} onChange={event => {
            if (event.target.value === "__manual__") { setManualRegion(true); setRegion(""); }
            else { setRegion(event.target.value); setLocality(""); setSuggestions([]); }
          }}>
            <option value="">Sélectionner une région</option>
            {regions.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
            <option value="__manual__">Autre région / saisir manuellement</option>
          </select>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>
            <input id={addressName + "-region"} value={region} disabled={disabled} required={required} onChange={event => setRegion(event.target.value)} placeholder="Saisir la région ou subdivision" maxLength={120}/>
            {regions.length > 0 && <button type="button" disabled={disabled} onClick={() => { setManualRegion(false); setRegion(""); }}>Choisir dans la liste</button>}
          </div>
        )}
      </div>
      <div className="field" style={{ position: "relative" }}>
        <label htmlFor={addressName + "-locality"}>Ville / Localité</label>
        <input id={addressName + "-locality"} value={locality} disabled={disabled} required={required} minLength={required ? 2 : undefined} maxLength={160}
          onChange={event => { setLocality(event.target.value); setLocalityOpen(true); }}
          onFocus={() => setLocalityOpen(true)} placeholder="Saisir ou rechercher une ville"/>
        {localityOpen && !disabled && region && (
          <div className="geo-dropdown-panel">
            {loading && <small role="status" style={{ padding: 8 }}>Recherche de localités…</small>}
            <div className="geo-dropdown-list">
              {suggestions.filter(item => !item.type || item.type === "city" || item.type === "commune").map((item, index) => (
                <button type="button" key={item.ref || item.name + index} onClick={() => { setLocality(item.name); setLocalityOpen(false); }}>
                  <strong>{item.name}</strong>
                  {(item.commune || item.district) && <small>{[item.commune, item.district].filter(Boolean).join(" · ")}</small>}
                </button>
              ))}
              <button type="button" onClick={() => setLocalityOpen(false)}>Conserver la localité saisie / fermer</button>
            </div>
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor={addressName + "-neighborhood"}>Quartier</label>
        <input id={addressName + "-neighborhood"} value={neighborhood} disabled={disabled} maxLength={160}
          onChange={event => setNeighborhood(event.target.value)} placeholder="Ex. : Tsianaloky"/>
      </div>
      <div className="field">
        <label htmlFor={addressName + "-details"}>Adresse détaillée</label>
        <textarea id={addressName + "-details"} value={detailedAddress} disabled={disabled} maxLength={700}
          onChange={event => setDetailedAddress(event.target.value)}
          placeholder={"Rue : Besarety, Bâtiment : Immeuble Trimobe, Repère : En face de Score Be"}/>
        <small>Un seul champ pour la rue, le bâtiment et le repère.</small>
      </div>
      <input type="hidden" name={addressName} value={combinedAddress}/>
    </div>
  );
}
