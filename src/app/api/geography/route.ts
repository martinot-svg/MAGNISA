import { NextRequest, NextResponse } from "next/server";
import { getCities, getCountries, getStatesByShort } from "countrycitystatejson";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";

export const runtime = "nodejs";

type GlobalGeocodingResult = {
  id: number;
  name: string;
  country_code?: string;
  admin1?: string;
  admin2?: string;
  feature_code?: string;
};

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
        results: REGISTRATION_REGIONS.map((item) => ({ code: item.code, name: item.name })),
        coverage: true,
      }, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
    }
    const states = getStatesByShort(country);
    return NextResponse.json({
      results: (states || []).map((name) => ({ code: name, name })),
      coverage: Array.isArray(states),
    }, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
  }

  const selectedRegion = (params.get("region") || "").trim().slice(0, 120);
  const query = (params.get("q") || "").trim().slice(0, 80);
  if (!selectedRegion || query.length < 2) {
    return NextResponse.json({ results: [], coverage: true });
  }
  // Madagascar's signup form stores stable internal region codes. Resolve the
  // code to its display name before consulting external geographic catalogues.
  const region = country === "MG"
    ? REGISTRATION_REGIONS.find((item) => item.code === selectedRegion)?.name || selectedRegion
    : selectedRegion;

  // First source: the bundled international country/state/city catalogue.
  const bundledCities = getCities(country, region) || [];
  const results = new Map<string, {
    ref: string; name: string; type: "city"; commune: string; district: string;
  }>();
  const needle = normalize(query);
  for (const name of bundledCities) {
    if (!normalize(name).includes(needle)) continue;
    const key = normalize(name);
    if (!results.has(key)) {
      results.set(key, { ref: `global:${country}:${encodeURIComponent(region)}:${encodeURIComponent(name)}`,
        name, type: "city", commune: name, district: region });
    }
  }

  // Second source: Open-Meteo's worldwide GeoNames-based gazetteer. Always
  // constrain matches by BOTH ISO country and first-level administrative area.
  // Never fall back to unfiltered worldwide results when the region is unknown.
  try {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.searchParams.set("name", query);
    url.searchParams.set("count", "100");
    url.searchParams.set("language", "en");
    url.searchParams.set("format", "json");
    const response = await fetch(url, {
      signal: request.signal,
      headers: { Accept: "application/json" },
      next: { revalidate: 1800 },
    });
    if (response.ok) {
      const payload = await response.json() as { results?: GlobalGeocodingResult[] };
      for (const place of payload.results || []) {
        if (place.country_code?.toUpperCase() !== country ||
            !place.admin1 || normalize(place.admin1) !== normalize(region) ||
            !place.name || (place.feature_code && !place.feature_code.startsWith("PPL"))) continue;
        const key = normalize(place.name);
        if (!results.has(key)) {
          results.set(key, {
            ref: `geonames:${place.id}`,
            name: place.name,
            type: "city",
            commune: place.admin2 || place.name,
            district: place.admin2 || region,
          });
        }
      }
    }
  } catch {
    // Keep bundled results available when the external gazetteer is unavailable.
  }

  return NextResponse.json({
    results: Array.from(results.values()).slice(0, 30),
    coverage: true,
  }, {
    headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=900" },
  });
}
