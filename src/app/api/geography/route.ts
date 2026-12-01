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

  const selectedRegion = (params.get("region") || "").trim().slice(0, 120);
  const query = (params.get("q") || "").trim().slice(0, 80);
  if (!selectedRegion || query.length < 2) {
    return NextResponse.json({ results: [], coverage: true });
  }

  const requestedRegionName = country === "MG"
    ? REGISTRATION_REGIONS.find(item => item.code === selectedRegion)?.name || selectedRegion
    : selectedRegion;
  const geoRegions = getGeoNamesRegions(country);
  const matchingRegion = geoRegions.find(item =>
    item.code === selectedRegion || normalize(item.name) === normalize(requestedRegionName)
  );
  const regionName = matchingRegion?.name || requestedRegionName;
  const regionCode = matchingRegion?.code;
  const results = new Map<string, {
    ref: string; name: string; type: "city"; commune: string; district: string;
  }>();
  const needle = normalize(query);

  // Primary catalogue: locally packaged GeoNames cities500, indexed by ISO country
  // and first-level administrative subdivision. No third-party request at runtime.
  const geoCities = getGeoNamesCities(country);
  for (const place of geoCities || []) {
    const belongsToRegion = regionCode
      ? place.admin1Code === regionCode
      : normalize(place.admin1Name) === normalize(regionName);
    if (!belongsToRegion || !normalize(place.name).includes(needle)) continue;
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

  // Keep the MIT bundled country/state/city catalogue as a fallback for places
  // that are not represented in the GeoNames cities500 population threshold.
  const bundledCities = getCities(country, regionName) || [];
  for (const name of bundledCities) {
    if (!normalize(name).includes(needle)) continue;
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
    results: Array.from(results.values()).slice(0, 30),
    coverage: geoCities !== null || bundledCities.length > 0,
  }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
