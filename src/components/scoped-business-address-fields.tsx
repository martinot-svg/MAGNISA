"use client";

import { useEffect, useMemo, useState } from "react";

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
  const [country, setCountry] = useState(defaultCountry);
  const [regions, setRegions] = useState<GeographyOption[]>([]);
  const [region, setRegion] = useState("");
  const [locality, setLocality] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [detailedAddress, setDetailedAddress] = useState(defaultAddress);
  const [suggestions, setSuggestions] = useState<LocalityOption[]>([]);
  const [localityOpen, setLocalityOpen] = useState(false);
  const [loading, setLoading] = useState(false);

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
          setCountry(event.target.value); setRegion(""); setLocality(""); setSuggestions([]);
        }}>
          {countries.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={addressName + "-region"}>Région / Province / État</label>
        {regions.length ? (
          <select id={addressName + "-region"} value={region} disabled={disabled} required={required} onChange={event => {
            setRegion(event.target.value); setLocality(""); setSuggestions([]);
          }} required>
            <option value="">Sélectionner une région</option>
            {regions.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select>
        ) : (
          <input id={addressName + "-region"} value={region} disabled={disabled} required={required} onChange={event => setRegion(event.target.value)} placeholder="Saisir la région ou subdivision" maxLength={120}/>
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
