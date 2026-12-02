import { NextRequest, NextResponse } from "next/server";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";
import { suggestMadagascarLocalities } from "@/lib/geo/madagascar-localities";
import { getGeoNamesCities } from "@/lib/geo/geonames-catalog";

export const runtime = "nodejs";

const normalize = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("en")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

// A locality name is not globally unique: several districts (and regions)
// legitimately contain places with the same name. Keep the administrative
// context in the key so one homonym cannot overwrite another.
const localityKey = (name: string, district: string) =>
  `${normalize(name)}|${normalize(district)}`;

const localityTypePriority: Record<"commune" | "fokontany" | "city", number> = {
  commune: 0,
  fokontany: 1,
  city: 2,
};

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const regionCode = (params.get("region") || "").trim();
  const query = (params.get("q") || "").trim().slice(0, 80);

  // Les suggestions sont toujours limitées à une région administrative.
  // Sans région, le catalogue GeoNames national ne doit jamais être renvoyé
  // en bloc : cela alourdirait le formulaire et mélangerait les homonymes.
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
  for (const item of suggestMadagascarLocalities(regionCode, query)) {
    results.set(localityKey(item.name, item.district), item);
  }

  // Source 2 — Gazetteer GeoNames local, strictement restreint à MG et à la
  // région administrative sélectionnée. Aucun appel réseau.
  const needle = normalize(query);
  for (const place of getGeoNamesCities("MG") || []) {
    if ((region && normalize(place.admin1Name) !== normalize(region.name)) ||
        (needle && !normalize(place.name).includes(needle))) continue;
    const key = localityKey(place.name, place.admin1Name);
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
    results: Array.from(results.values()).sort((a, b) =>
      localityTypePriority[a.type] - localityTypePriority[b.type] ||
      a.name.localeCompare(b.name, "fr") ||
      a.district.localeCompare(b.district, "fr")),
    coverage: true,
  }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
