import { NextRequest, NextResponse } from "next/server";
import { suggestMadagascarLocalities } from "@/lib/geo/madagascar-localities";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";

export const runtime = "nodejs";

type GeoPlace = { id: number; name: string; country_code?: string; admin1?: string; admin2?: string; feature_code?: string };
const normalize = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("en")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const regionCode = (params.get("region") || "").trim();
  const query = (params.get("q") || "").trim().slice(0, 80);
  if (query.length < 2) return NextResponse.json({ results: [], coverage: true });
  const region = REGISTRATION_REGIONS.find(item => item.code === regionCode);
  if (!region) return NextResponse.json({ results: [], coverage: false }, { status: 400 });

  const results = new Map<string, ReturnType<typeof suggestMadagascarLocalities>[number]>();
  for (const item of suggestMadagascarLocalities(regionCode, query, 20)) {
    results.set(normalize(item.name), item);
  }

  // Supplement the national gazetteer with the worldwide GeoNames-backed source.
  // Never accept a result outside Madagascar or the selected administrative region.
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
      const payload = await response.json() as { results?: GeoPlace[] };
      for (const place of payload.results || []) {
        if (place.country_code?.toUpperCase() !== "MG" ||
            !place.admin1 || normalize(place.admin1) !== normalize(region.name) ||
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
    }
  } catch {
    // Keep the national gazetteer available during upstream outages.
  }

  return NextResponse.json({
    results: Array.from(results.values()).slice(0, 30),
    coverage: true,
  }, { headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=900" } });
}
