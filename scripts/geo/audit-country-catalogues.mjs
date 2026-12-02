import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { getCities, getCountries, getStatesByShort } from "countrycitystatejson";

const root = process.cwd();
const dataDir = join(root, "src/lib/geo/geonames");
const outputDir = join(root, "artifacts");
const normalize = value => String(value || "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("en")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

function readGzipJson(filename) {
  const path = join(dataDir, filename);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${filename}: ${error.message}`);
  }
}

const manifestPath = join(dataDir, "manifest.json");
if (!existsSync(manifestPath) || !existsSync(join(dataDir, "regions.json.gz"))) {
  throw new Error("GeoNames catalogue is not prepared. Run: node scripts/geo/prepare-geonames-cities.mjs --refresh");
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const geoRegionsByCountry = readGzipJson("regions.json.gz") || {};
const countries = getCountries();
const report = [];

for (const country of countries) {
  const code = country.shortName;
  if (!/^[A-Z]{2}$/.test(code || "")) continue;

  const geoRegions = geoRegionsByCountry[code] || [];
  const bundledRegions = getStatesByShort(code) || [];
  const geoCities = readGzipJson(`cities-${code}.json.gz`);
  const bundledCitiesByRegion = new Map(
    bundledRegions.map(region => [region, getCities(code, region) || []])
  );
  const geoRegionCodes = new Set(geoRegions.map(region => region.code));
  const geoRegionNames = new Set(geoRegions.map(region => normalize(region.name)));
  const bundledRegionNames = new Set(bundledRegions.map(normalize));

  const unmatchedGeoRegions = geoRegions
    .filter(region => !bundledRegionNames.has(normalize(region.name)))
    .map(region => ({ code: region.code, name: region.name }));
  const unmatchedBundledRegions = bundledRegions
    .filter(region => !geoRegionNames.has(normalize(region)));

  const geoCitiesByAdmin1 = new Map();
  for (const city of geoCities || []) {
    if (!geoCitiesByAdmin1.has(city.admin1Code)) geoCitiesByAdmin1.set(city.admin1Code, []);
    geoCitiesByAdmin1.get(city.admin1Code).push(city.name);
  }

  const regionComparisons = geoRegions.map(region => {
    const bundledRegion = bundledRegions.find(name => normalize(name) === normalize(region.name)) || null;
    const geoNames = geoCitiesByAdmin1.get(region.code) || [];
    const bundledNames = bundledRegion ? (bundledCitiesByRegion.get(bundledRegion) || []) : [];
    const geoNameSet = new Set(geoNames.map(normalize));
    const bundledNameSet = new Set(bundledNames.map(normalize));
    const sharedCityNames = [...geoNameSet].filter(name => bundledNameSet.has(name)).length;
    return {
      geoNamesRegionCode: region.code,
      geoNamesRegion: region.name,
      countrycitystateRegion: bundledRegion,
      geoNamesCityCount: geoNames.length,
      countrycitystateCityCount: bundledNames.length,
      sharedNormalizedCityNameCount: sharedCityNames,
      geoNamesOnlyCityNameCount: [...geoNameSet].filter(name => !bundledNameSet.has(name)).length,
      countrycitystateOnlyCityNameCount: [...bundledNameSet].filter(name => !geoNameSet.has(name)).length,
      regionNameMatched: Boolean(bundledRegion),
    };
  });

  const geoCitiesWithoutKnownAdmin1 = (geoCities || [])
    .filter(city => !geoRegionCodes.has(city.admin1Code)).length;
  const bundledCityCount = [...bundledCitiesByRegion.values()]
    .reduce((total, names) => total + names.length, 0);

  report.push({
    countryCode: code,
    countryName: country.name,
    geoNamesRegionCount: geoRegions.length,
    countrycitystateRegionCount: bundledRegions.length,
    geoNamesCityCount: (geoCities || []).length,
    geoNamesCityFilePresent: geoCities !== null,
    countrycitystateCityCount: bundledCityCount,
    regionNamesOnlyInGeoNames: unmatchedGeoRegions,
    regionNamesOnlyInCountrycitystatejson: unmatchedBundledRegions,
    geoNamesRegionsWithoutCities: geoRegions
      .filter(region => !(geoCitiesByAdmin1.get(region.code) || []).length)
      .map(region => region.name),
    countrycitystateRegionsWithoutCities: bundledRegions
      .filter(region => !(bundledCitiesByRegion.get(region) || []).length),
    geoNamesCitiesWithoutKnownAdmin1: geoCitiesWithoutKnownAdmin1,
    regionComparisons,
    reviewRequired: unmatchedGeoRegions.length > 0 ||
      unmatchedBundledRegions.length > 0 ||
      geoCitiesWithoutKnownAdmin1 > 0 ||
      geoRegions.length === 0 ||
      bundledRegions.length === 0 ||
      (!geoCities || geoCities.length === 0) ||
      bundledCityCount === 0,
  });
}

const summary = {
  generatedAt: new Date().toISOString(),
  sources: {
    geoNames: "GeoNames cities500 + admin1CodesASCII",
    countrycitystatejson: "Pinned dependency version from package-lock.json",
  },
  geoNamesManifest: manifest,
  countryCount: report.length,
  countriesRequiringReview: report.filter(country => country.reviewRequired).length,
  countriesWithoutAnyRegions: report.filter(country =>
    country.geoNamesRegionCount === 0 && country.countrycitystateRegionCount === 0
  ).map(country => country.countryCode),
  countriesWithoutAnyCities: report.filter(country =>
    country.geoNamesCityCount === 0 && country.countrycitystateCityCount === 0
  ).map(country => country.countryCode),
  countries: report,
};

mkdirSync(outputDir, { recursive: true });
const outputPath = join(outputDir, "geography-country-audit.json");
writeFileSync(outputPath, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify({
  output: outputPath,
  countryCount: summary.countryCount,
  countriesRequiringReview: summary.countriesRequiringReview,
  countriesWithoutAnyRegions: summary.countriesWithoutAnyRegions,
  countriesWithoutAnyCities: summary.countriesWithoutAnyCities,
}, null, 2));
