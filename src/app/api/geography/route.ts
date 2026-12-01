import { NextRequest, NextResponse } from "next/server";
import { getCities, getCountries, getStatesByShort } from "countrycitystatejson";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";
import { getGeoNamesCities, getGeoNamesRegions } from "@/lib/geo/geonames-catalog";

export const runtime = "nodejs";

const normalize = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("en")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const country = (params.get("country") || "").trim().toUpperCase();
  const kind = params.get("kind");

  if (kind === "countries") {
    const results = getCountries().flatMap(item => {
      const code = item.shortName;
      const name = item.name;
      return typeof code === "string" && /^[A-Z]{2}$/.test(code) &&
        typeof name === "string" && name.length > 0
        ? [{ code, name }]
        : [];
    }).sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return NextResponse.json({ results, coverage: true }, {
      headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" },
    });
  }

  if (!/^[A-Z]{2}$/.test(country) || !["regions", "cities"].includes(kind || "")) {
    return NextResponse.json({ results: [], coverage: false }, { status: 400 });
  }

  if (kind === "regions") {
    if (country === "MG") {
      return NextResponse.json({
        results: REGISTRATION_REGIONS.map(item => ({ code: item.code, name: item.name })),
        coverage: true,
      }, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
    }
    const geoRegions = getGeoNamesRegions(country);
    const states = getStatesByShort(country) || [];
    const results = geoRegions.length
      ? geoRegions
      : states.map(name => ({ code: name, name }));
    return NextResponse.json({
      results,
      coverage: geoRegions.length > 0 || Array.isArray(states),
    }, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
  }

  // kind === "cities"
  const selectedRegion = (params.get("region") || "").trim().slice(0, 120);
  const query = (params.get("q") || "").trim().slice(0, 80);

  // Résolution de la région AVANT la garde : on a besoin du code/nom canonique.
  let regionCode: string | undefined;
  let regionName: string;

  if (country === "MG") {
    const mgRegion = REGISTRATION_REGIONS.find(item => item.code === selectedRegion);
    regionCode = mgRegion?.code;
    regionName = mgRegion?.name || selectedRegion;
  } else {
    const geoRegions = getGeoNamesRegions(country);
    const matchingRegion = geoRegions.find(item =>
      item.code === selectedRegion ||
      normalize(item.name) === normalize(selectedRegion)
    );
    regionCode = matchingRegion?.code;
    regionName = matchingRegion?.name || selectedRegion;
  }

  // Garde : sans région sélectionnée, on ne renvoie rien.
  // On ignore aussi les recherches d'un seul caractère (trop bruitées).
  if (!selectedRegion) {
    return NextResponse.json({ results: [], coverage: true });
  }
  if (query.length === 1) {
    return NextResponse.json({ results: [], coverage: true });
  }

  const results = new Map<string, {
    ref: string; name: string; type: "city"; commune: string; district: string;
  }>();
  const needle = normalize(query);

  // Source 1 — Catalogue GeoNames local (cities500), indexé par pays et
  // subdivision administrative de premier niveau. Aucun appel réseau au runtime.
  const geoCities = getGeoNamesCities(country);
  for (const place of geoCities || []) {
    const belongsToRegion = !selectedRegion || (regionCode
      ? place.admin1Code === regionCode
      : normalize(place.admin1Name) === normalize(regionName));
    if (!belongsToRegion || (needle && !normalize(place.name).includes(needle))) continue;
    const key = normalize(place.name);
    if (!results.has(key)) {
      results.set(key, {
        ref: `geonames:${place.id}`,
        name: place.name,
        type: "city",
        commune: place.name,
        district: place.admin1Name,
      });
    }
  }

  // Source 2 — Catalogue bundled (countrycitystatejson), utile pour les lieux
  // absents du seuil de population de cities500.
  const bundledCities = getCities(country, regionName) || [];
  for (const name of bundledCities) {
    if (selectedRegion && normalize(regionName) !== normalize(selectedRegion) && !regionCode) continue;
    if (needle && !normalize(name).includes(needle)) continue;
    const key = normalize(name);
    if (!results.has(key)) {
      results.set(key, {
        ref: `global:${country}:${encodeURIComponent(regionName)}:${encodeURIComponent(name)}`,
        name,
        type: "city",
        commune: name,
        district: regionName,
      });
    }
  }

  return NextResponse.json({
    results: Array.from(results.values()).sort((a, b) => a.name.localeCompare(b.name, "fr")).slice(0, 30),
    coverage: (geoCities !== null && geoCities !== undefined) || bundledCities.length > 0,
  }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}