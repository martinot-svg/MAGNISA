import { NextRequest, NextResponse } from "next/server";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";
import { suggestMadagascarLocalities } from "@/lib/geo/madagascar-localities";
import { getGeoNamesCities } from "@/lib/geo/geonames-catalog";

export const runtime = "nodejs";

type GlobalPlace = {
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
  const regionCode = (params.get("region") || "").trim();
  const query = (params.get("q") || "").trim().slice(0, 80);

  if (query.length < 2) {
    return NextResponse.json({ results: [], coverage: true });
  }

  const region = REGISTRATION_REGIONS.find(item => item.code === regionCode);
  if (!region) {
    return NextResponse.json({ results: [], coverage: false }, { status: 400 });
  }

  const results = new Map<string, {
    ref: string;
    name: string;
    commune: string;
    district: string;
    type: "fokontany" | "commune" | "city";
  }>();

  // Source 1 — Catalogue local malgache (fokontany, communes, villes).
  for (const item of suggestMadagascarLocalities(regionCode, query, 30)) {
    results.set(normalize(item.name), item);
  }

  // Source 2 — Gazetteer GeoNames local, strictement restreint à MG et à la
  // région administrative sélectionnée. Aucun appel réseau.
  const needle = normalize(query);
  for (const place of getGeoNamesCities("MG") || []) {
    if (normalize(place.admin1Name) !== normalize(region.name) ||
        !normalize(place.name).includes(needle)) continue;
    const key = normalize(place.name);
    if (!results.has(key)) {
      results.set(key, {
        ref: `geonames:${place.id}`,
        name: place.name,
        commune: place.name,
        district: place.admin1Name,
        type: "city",
      });
    }
  }

  // Source 3 — Fallback Open-Meteo (GeoNames) : le catalogue 2018 omet certains
  // grands centres urbains. On qualifie la recherche par région + pays pour
  // éviter les homonymes d'autres régions/pays.
  try {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    const searches = [`${query}, ${region.name}`, query];
    for (const search of searches) {
      url.searchParams.set("name", search);
      url.searchParams.set("count", "100");
      url.searchParams.set("language", "en");
      url.searchParams.set("format", "json");
      url.searchParams.set("countryCode", "MG");
      const response = await fetch(url, {
        signal: request.signal,
        headers: { Accept: "application/json" },
        next: { revalidate: 1800 },
      });
      if (!response.ok) continue;
      const payload = await response.json() as { results?: GlobalPlace[] };
      for (const place of payload.results || []) {
        if (place.country_code?.toUpperCase() !== "MG" ||
            normalize(place.admin1 || "") !== normalize(region.name) ||
            !place.name ||
            (place.feature_code && !place.feature_code.startsWith("PPL"))) continue;
        const key = normalize(place.name);
        if (!results.has(key)) {
          results.set(key, {
            ref: `geonames:${place.id}`,
            name: place.name,
            commune: place.admin2 || place.name,
            district: place.admin2 || region.name,
            type: "city",
          });
        }
      }
      if (results.size > 0) break;
    }
  } catch {
    // Conserver les résultats du catalogue si le géocodeur global est indisponible.
  }

  return NextResponse.json({
    results: Array.from(results.values()).slice(0, 30),
    coverage: true,
  }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}