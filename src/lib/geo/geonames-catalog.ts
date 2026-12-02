import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

export type GeoNamesRegion = { code: string; name: string };
export type GeoNamesCity = {
  id: number;
  name: string;
  latitude?: number;
  longitude?: number;
  admin1Code: string;
  admin1Name: string;
  admin2Code: string;
  population: number;
  featureCode: string;
  admin1SourceCode?: string;
  admin1OverrideSource?: string;
};

let regionsCache: Record<string, GeoNamesRegion[]> | null | undefined;
const citiesCache = new Map<string, GeoNamesCity[] | null>();

function readCompressedJson<T>(filename: string): T | null {
  try {
    const compressed = readFileSync(join(process.cwd(), "src/lib/geo/geonames", filename));
    return JSON.parse(gunzipSync(compressed).toString("utf8")) as T;
  } catch {
    // Local development remains usable before the build-time catalogue is prepared.
    return null;
  }
}

export function getGeoNamesRegions(country: string): GeoNamesRegion[] {
  if (regionsCache === undefined) {
    regionsCache = readCompressedJson<Record<string, GeoNamesRegion[]>>("regions.json.gz");
  }
  return regionsCache?.[country.toUpperCase()] || [];
}

export function getGeoNamesCities(country: string): GeoNamesCity[] | null {
  const code = country.toUpperCase();
  if (!citiesCache.has(code)) {
    citiesCache.set(code, readCompressedJson<GeoNamesCity[]>(`cities-${code}.json.gz`));
  }
  return citiesCache.get(code) || null;
}
