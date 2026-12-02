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
    // GeoNames is preferred for stable subdivision codes, but it can be
    // incomplete for a country. Keep package-only provinces/states as fallback.
    const geoRegionNames = new Set(geoRegions.map(region => normalize(region.name)));
    const bundledOnlyRegions = states
      .filter(name => !geoRegionNames.has(normalize(name)))
      .map(name => ({ code: name, name }));
    const results = [...geoRegions, ...bundledOnlyRegions];
    return NextResponse.json({
      results,
      coverage: results.length > 0,
    }, { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
  }

  // kind === "cities"
  const selectedRegion = (params.get("region") || "").trim().slice(0, 120);
  const query = (params.get("q") || "").trim().slice(0, 80);

  if (!selectedRegion) {
    return NextResponse.json({ results: [], coverage: false });
  }

  let regionCode: string | undefined;
  let regionName = selectedRegion;
  let bundledRegionName = selectedRegion;
  let regionExists = false;

  if (country === "MG") {
    const mgRegion = REGISTRATION_REGIONS.find(item => item.code === selectedRegion);
    regionCode = mgRegion?.code;
    regionName = mgRegion?.name || selectedRegion;
    bundledRegionName = regionName;
    regionExists = Boolean(mgRegion);
  } else {
    const geoRegions = getGeoNamesRegions(country);
    const states = getStatesByShort(country) || [];
    const matchingRegion = geoRegions.find(item =>
      item.code === selectedRegion ||
      normalize(item.name) === normalize(selectedRegion)
    );
    const matchingBundledRegion = states.find(name =>
      normalize(name) === normalize(matchingRegion?.name || selectedRegion)
    ) || states.find(name => normalize(name) === normalize(selectedRegion));
    regionCode = matchingRegion?.code;
    regionName = matchingRegion?.name || matchingBundledRegion || selectedRegion;
    bundledRegionName = matchingBundledRegion || regionName;
    regionExists = Boolean(matchingRegion || matchingBundledRegion);
  }

  const results = new Map<string, {
    ref: string; name: string; type: "city"; commune: string; district: string;
  }>();
  const needle = normalize(query);

  // Source 1 — GeoNames cities500, strictly restricted to the selected region.
  const geoCities = getGeoNamesCities(country);
  const geoRegionCities = (geoCities || []).filter(place => regionCode
    ? place.admin1Code === regionCode
    : normalize(place.admin1Name) === normalize(regionName));

  for (const place of geoRegionCities) {
    if (needle && !normalize(place.name).includes(needle)) continue;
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

  // Source 2 — countrycitystatejson supplements places missing from cities500.
  // Use the exact bundled state label when available: GeoNames and the package
  // can name the same subdivision differently, so querying with the GeoNames
  // label alone can silently hide the package's complete city list.
  const bundledCities = getCities(country, bundledRegionName) || [];
  for (const name of bundledCities) {
    if (!regionExists || (needle && !normalize(name).includes(needle))) continue;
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

  // Coverage is region-specific and independent from the user's search term:
  // an empty search result must not be reported as available when both sources
  // contain no city for that region (or when the region itself is unknown).
  const coverage = regionExists && (geoRegionCities.length > 0 || bundledCities.length > 0);

  return NextResponse.json({
    results: Array.from(results.values()).sort((a, b) => a.name.localeCompare(b.name, "fr")),
    coverage,
  }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
