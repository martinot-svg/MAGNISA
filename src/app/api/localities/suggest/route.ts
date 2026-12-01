import { NextRequest, NextResponse } from "next/server";
import { suggestMadagascarLocalities } from "@/lib/geo/madagascar-localities";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";
import { getGeoNamesCities } from "@/lib/geo/geonames-catalog";

export const runtime = "nodejs";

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
  for (const item of suggestMadagascarLocalities(regionCode, query, 30)) {
    results.set(normalize(item.name), item);
  }

  // Add the locally packaged GeoNames gazetteer, strictly constrained to MG
  // and the selected first-level administrative region.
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

  return NextResponse.json({
    results: Array.from(results.values()).slice(0, 30),
    coverage: true,
  }, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
}
