import { NextRequest, NextResponse } from "next/server";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";
import { suggestMadagascarLocalities } from "@/lib/geo/madagascar-localities";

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
  .replace(/[\\u0300-\\u036f]/g, "")
  .toLocaleLowerCase("en")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const regionCode = (params.get("region") || "").trim();
  const query = (params.get("q") || "").trim().slice(0, 80);
  const region = REGISTRATION_REGIONS.find((item) => item.code === regionCode);
  if (!region || query.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const results = new Map<string, {
    ref: string;
    name: string;
    commune: string;
    district: string;
    type: "fokontany" | "commune" | "city";
  }>();
  for (const item of suggestMadagascarLocalities(regionCode, query, 20)) {
    if (item.type === "commune" || item.type === "city") {
      results.set(normalize(item.name), item);
    }
  }

  // The bundled 2018 Madagascar catalogue omits major urban centres in some
  // regions. Supplement it with country- and region-scoped GeoNames results.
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
            !place.name || (place.feature_code && !place.feature_code.startsWith("PPL"))) continue;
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
    // Retain catalogue results if the global geocoder is temporarily unavailable.
  }

  return NextResponse.json({ results: Array.from(results.values()).slice(0, 30) }, {
    headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=900" },
  });
}
