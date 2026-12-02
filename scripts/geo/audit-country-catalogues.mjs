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

const geoNamesAdmin1ReviewNotes = {
  CI: {
    status: "candidate_region_not_proven_for_exact_locality",
    summary: "Kobadukrom is reported near the Koun-Fao area, and an Ivorian government CIES report documents Koun-Fao within the Gontougo region and Gontougo within Zanzan District. The report does not identify Kobadukrom itself or establish its exact administrative containment. Do not remap to Zanzan District until the official locality register or validated boundary polygon confirms the point.",
    affectedGeoNamesIds: [11752397],
    evidence: [
      { source: "https://www.gouv.ci/doc/1722342806Constat-d-Impact-Environnemental-et-Social-CIES-Rapport-final-Tome-1-Juin-2024.pdf", supports: "Official Ivorian report documents Gontougo, the Koun-Fao department, and the current district/region hierarchy; it does not name Kobadukrom." },
      { source: "https://salb.un.org/en/data/civ", supports: "UN SALB identifies BNETD as Côte d’Ivoire’s national geospatial information authority and lists validated administrative boundary data." }
    ]
  },
  EH: {
    status: "territorial_status_requires_explicit_country_policy",
    summary: "Dakhla is catalogued by GeoNames under EH but also appears with Morocco as an alternate country. Moroccan official sources describe Dakhla-Oued Ed-Dahab as an administrative region under MA. This does not authorize assigning an EH record to an MA admin1 code. Preserve the original EH reference until MAGNISA defines and documents its territorial-country policy.",
    affectedGeoNamesIds: [2463447],
    evidence: [
      { source: "https://www.collectivites-territoriales.gov.ma/sites/default/files/pnct/2021-01/MONOGRAPHIE%20DE%20LA%20REGION%20DE%20DAKHLA_OUED%20EDDAHAB%20FR.pdf", supports: "Moroccan official monograph describes the Dakhla-Oued Ed-Dahab region and its provinces." },
      { source: "https://www.geonames.org/11281886/dakhla-oued-ed-dahab.html", supports: "GeoNames identifies Dakhla-Oued Ed-Dahab as ADM1 under MA and records EH as an alternate country." }
    ]
  },
  MO: {
    status: "legacy_code_not_equivalent_to_current_parish_catalogue",
    summary: "Macau's GeoNames city record carries admin1Code 02, introduced in its GeoNames edit history in 2010. GeoNames' current Macao subdivision page lists eight parish-like geographic entries without ISO subdivision codes; the 2026 Macao Yearbook describes the SAR and its principal geographical areas. No evidence reviewed establishes that legacy code 02 equals a current first-level administrative unit. Do not convert it to a parish or invent an ADM1 region.",
    affectedGeoNamesIds: [1821274],
    evidence: [
      { source: "https://www.geonames.org/history/1821274", supports: "GeoNames edit history records the admin1 value 02 being added in 2010." },
      { source: "https://www.geonames.org/MO/administrative-division-macao.html", supports: "GeoNames currently lists eight Macao parish entries, with no ISO-3166-2 subdivision codes." },
      { source: "https://yearbook.gcs.gov.mo/yearbook_pdf/2026/myb2026e.pdf", supports: "Official Macao Yearbook describes the SAR's principal geographical areas and government structure." }
    ]
  },
  SG: {
    status: "legacy_cdc_codes_not_verified_against_current_locality_boundaries",
    summary: "The 21 affected records carry legacy codes 01–05. GeoNames labels these Central Singapore, North East, North West, South East and South West, which correspond to CDC district naming. Singapore's URA separately defines five planning regions and planning areas. The official CDC page lists constituencies under each CDC, not all 21 GeoNames locality points. Do not equate CDC districts with URA planning regions or remap the 21 places by name alone; verify each coordinate against authoritative current boundaries first.",
    affectedGeoNamesIds: [7289766, 1882033, 7289746, 7289740, 1880131, 1884365, 7281987, 1880348, 7289760, 1884737, 1882778, 1880469, 1880226, 1882316, 1880137, 1882155, 1884382, 1880723, 1881952, 1884367, 1881953],
    evidence: [
      { source: "https://www.cdc.gov.sg/about-us/five-districts/", supports: "Singapore government lists five CDC districts and their constituencies." },
      { source: "https://www.ura.gov.sg/land-planning/master-plan/master-plan-2025/regional-plans/", supports: "URA describes the current planning regions and regional plans." },
      { source: "https://data.gov.sg/datasets/d_4765db0e87b9c86336792efe8a1f7a66/view", supports: "URA planning-area boundary dataset exposes planning-area polygons and REGION_N/REGION_C attributes." }
    ]
  }
};

function readGzipJson(filename) {
  const path = join(dataDir, filename);
  if (!existsSync(path)) return { present: false, data: null, error: null };
  try {
    return { present: true, data: JSON.parse(gunzipSync(readFileSync(path)).toString("utf8")), error: null };
  } catch (error) {
    return { present: true, data: null, error: error.message };
  }
}

const manifestPath = join(dataDir, "manifest.json");
if (!existsSync(manifestPath)) {
  throw new Error("GeoNames manifest is missing. Run: node scripts/geo/prepare-geonames-cities.mjs --refresh");
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const regionFile = readGzipJson("regions.json.gz");
if (regionFile.error) throw new Error(`Cannot read regions.json.gz: ${regionFile.error}`);
if (!regionFile.present || !regionFile.data || typeof regionFile.data !== "object") {
  throw new Error("GeoNames regions catalogue is missing or invalid.");
}
const geoRegionsByCountry = regionFile.data;
const countries = getCountries();
const report = [];

for (const country of countries) {
  const code = country.shortName;
  if (!/^[A-Z]{2}$/.test(code || "")) continue;

  const geoRegions = Array.isArray(geoRegionsByCountry[code]) ? geoRegionsByCountry[code] : [];
  const bundledRegions = getStatesByShort(code) || [];
  const cityFile = readGzipJson(`cities-${code}.json.gz`);
  if (cityFile.error) throw new Error(`Cannot read cities-${code}.json.gz: ${cityFile.error}`);
  const geoCities = Array.isArray(cityFile.data) ? cityFile.data : [];
  const geoRegionCodes = new Set(geoRegions.map(region => region.code));
  const geoRegionNames = new Set(geoRegions.map(region => normalize(region.name)));
  const bundledRegionNames = new Set(bundledRegions.map(normalize));
  const bundledCitiesByRegion = new Map(
    bundledRegions.map(region => [region, getCities(code, region) || []])
  );

  const geoRegionByName = new Map(geoRegions.map(region => [normalize(region.name), region]));
  const bundledRegionByName = new Map(bundledRegions.map(region => [normalize(region), region]));
  const allRegionNames = new Set([...geoRegionByName.keys(), ...bundledRegionByName.keys()]);

  const regionComparisons = [...allRegionNames].sort().map(normalizedName => {
    const geoRegion = geoRegionByName.get(normalizedName) || null;
    const bundledRegion = bundledRegionByName.get(normalizedName) || null;
    const geoNames = geoRegion
      ? geoCities.filter(city => city.admin1Code === geoRegion.code).map(city => city.name)
      : null;
    const bundledNames = bundledRegion
      ? (bundledCitiesByRegion.get(bundledRegion) || [])
      : null;
    const geoNameSet = new Set((geoNames || []).map(normalize));
    const bundledNameSet = new Set((bundledNames || []).map(normalize));
    const shared = [...geoNameSet].filter(name => bundledNameSet.has(name)).length;
    return {
      normalizedRegionName: normalizedName,
      geoNamesRegionCode: geoRegion?.code ?? null,
      geoNamesRegion: geoRegion?.name ?? null,
      countrycitystateRegion: bundledRegion,
      presentInGeoNames: Boolean(geoRegion),
      presentInCountrycitystatejson: Boolean(bundledRegion),
      geoNamesCityCount: geoNames?.length ?? null,
      countrycitystateCityCount: bundledNames?.length ?? null,
      sharedNormalizedCityNameCount: shared,
      geoNamesOnlyCityNameCount: geoNames === null ? null : [...geoNameSet].filter(name => !bundledNameSet.has(name)).length,
      countrycitystateOnlyCityNameCount: bundledNames === null ? null : [...bundledNameSet].filter(name => !geoNameSet.has(name)).length,
      cityCatalogueStatus: geoNames === null ? "not_comparable_geo_region_missing"
        : bundledNames === null ? "not_comparable_package_region_missing"
        : geoNames.length === 0 && bundledNames.length === 0 ? "empty_in_both"
        : geoNames.length === 0 ? "empty_in_geonames"
        : bundledNames.length === 0 ? "empty_in_countrycitystatejson"
        : "populated_in_both",
    };
  });

  const citiesWithoutAdmin1 = geoCities.filter(city => !city.admin1Code).length;
  // GeoNames reserves admin1Code "00" for general/countrywide features; it is not an unknown region.
  const citiesWithGeneralAdmin1 = geoCities.filter(city => city.admin1Code === "00").length;
  const citiesWithVerifiedAdmin1Overrides = geoCities.filter(city => city.admin1OverrideSource);
  const citiesWithUnknownAdmin1 = geoCities.filter(city =>
    city.admin1Code && city.admin1Code !== "00" && !geoRegionCodes.has(city.admin1Code)
  );
  const bundledCityCount = [...bundledCitiesByRegion.values()]
    .reduce((total, names) => total + names.length, 0);
  const geoCityFileStatus = !cityFile.present ? "file_missing"
    : geoCities.length === 0 ? "file_present_but_empty" : "populated";
  const geoRegionStatus = geoRegions.length === 0 ? "no_regions" : "populated";
  const bundledRegionStatus = bundledRegions.length === 0 ? "no_regions" : "populated";
  const geoCityStatus = !cityFile.present ? "catalogue_missing"
    : geoCities.length === 0 ? "catalogue_empty" : "populated";
  const bundledCityStatus = bundledCityCount === 0 ? "catalogue_empty" : "populated";
  const unmatchedGeoRegions = geoRegions
    .filter(region => !bundledRegionNames.has(normalize(region.name)))
    .map(region => ({ code: region.code, name: region.name }));
  const unmatchedBundledRegions = bundledRegions
    .filter(region => !geoRegionNames.has(normalize(region)));

  const regionAvailability = geoRegions.length > 0 && bundledRegions.length > 0
    ? unmatchedGeoRegions.length === 0 && unmatchedBundledRegions.length === 0 ? "regions_match_by_normalized_name" : "regions_differ"
    : geoRegions.length > 0 ? "geonames_only"
    : bundledRegions.length > 0 ? "countrycitystatejson_only" : "missing_in_both";
  const cityAvailability = geoCities.length > 0 && bundledCityCount > 0 ? "cities_populated_in_both"
    : geoCities.length > 0 ? "geonames_only"
    : bundledCityCount > 0 ? "countrycitystatejson_only"
    : !cityFile.present ? "geonames_file_missing_and_package_empty" : "empty_in_both";

  const issues = [];
  if (!geoRegions.length && !bundledRegions.length) issues.push("no_regions_in_either_source");
  if (!cityFile.present) issues.push("geonames_city_file_missing");
  if (cityFile.present && !geoCities.length) issues.push("geonames_city_file_empty");
  if (!bundledCityCount) issues.push("countrycitystate_city_catalogue_empty");
  if (unmatchedGeoRegions.length) issues.push("regions_only_in_geonames");
  if (unmatchedBundledRegions.length) issues.push("regions_only_in_countrycitystatejson");
  if (citiesWithoutAdmin1) issues.push("geonames_cities_without_admin1");
  if (citiesWithUnknownAdmin1.length) issues.push("geonames_cities_with_unknown_admin1");
  if (regionComparisons.some(region => region.cityCatalogueStatus === "empty_in_both")) issues.push("regions_empty_in_both_city_sources");
  if (regionComparisons.some(region => region.cityCatalogueStatus === "empty_in_geonames")) issues.push("regions_empty_in_geonames");
  if (regionComparisons.some(region => region.cityCatalogueStatus === "empty_in_countrycitystatejson")) issues.push("regions_empty_in_countrycitystatejson");

  report.push({
    countryCode: code,
    countryName: country.name,
    sourceStatus: {
      geoNamesRegions: geoRegionStatus,
      countrycitystateRegions: bundledRegionStatus,
      geoNamesCities: geoCityStatus,
      geoNamesCityFile: geoCityFileStatus,
      countrycitystateCities: bundledCityStatus,
    },
    geoNamesRegionCount: geoRegions.length,
    countrycitystateRegionCount: bundledRegions.length,
    geoNamesCityCount: geoCities.length,
    geoNamesCityFilePresent: cityFile.present,
    countrycitystateCityCount: bundledCityCount,
    regionAvailability,
    cityAvailability,
    regionNamesOnlyInGeoNames: unmatchedGeoRegions,
    regionNamesOnlyInCountrycitystatejson: unmatchedBundledRegions,
    geoNamesRegionsWithoutCities: geoRegions
      .filter(region => !geoCities.some(city => city.admin1Code === region.code))
      .map(region => ({ code: region.code, name: region.name })),
    countrycitystateRegionsWithoutCities: bundledRegions
      .filter(region => !(bundledCitiesByRegion.get(region) || []).length),
    geoNamesCitiesWithoutAdmin1: citiesWithoutAdmin1,
    geoNamesCitiesWithoutAdmin1Details: geoCities
      .filter(city => !city.admin1Code)
      .map(city => ({ id: city.id, name: city.name, latitude: city.latitude, longitude: city.longitude, featureCode: city.featureCode })),
    geoNamesCitiesWithGeneralAdmin1: citiesWithGeneralAdmin1,
    geoNamesCitiesWithVerifiedAdmin1Overrides: citiesWithVerifiedAdmin1Overrides.length,
    geoNamesVerifiedAdmin1OverrideDetails: citiesWithVerifiedAdmin1Overrides.map(city => ({
      id: city.id,
      name: city.name,
      sourceAdmin1Code: city.admin1SourceCode,
      resolvedAdmin1Code: city.admin1Code,
      resolvedAdmin1Name: city.admin1Name,
      evidence: city.admin1OverrideSource,
    })),
    geoNamesCitiesWithUnknownAdmin1: citiesWithUnknownAdmin1.length,
    geoNamesUnknownAdmin1Codes: [...new Set(citiesWithUnknownAdmin1.map(city => city.admin1Code))].sort(),
    geoNamesCitiesWithUnknownAdmin1Details: citiesWithUnknownAdmin1.map(city => ({
      id: city.id,
      name: city.name,
      latitude: city.latitude,
      longitude: city.longitude,
      admin1Code: city.admin1Code,
      admin1Name: city.admin1Name || null,
      featureCode: city.featureCode,
    })),
    geoNamesUnknownAdmin1CodeDetails: [...new Set(citiesWithUnknownAdmin1.map(city => city.admin1Code))]
      .sort()
      .map(admin1Code => {
        const affectedCities = citiesWithUnknownAdmin1.filter(city => city.admin1Code === admin1Code);
        return {
          admin1Code,
          cityCount: affectedCities.length,
          cityIds: affectedCities.map(city => city.id),
          cityNames: affectedCities.map(city => city.name),
          absentFromCurrentRegionCatalogue: true,
          countryHasNoCurrentAdmin1Regions: geoRegions.length === 0,
        };
      }),
    geoNamesAdmin1ReferenceStatus: citiesWithUnknownAdmin1.length === 0
      ? "all_references_resolve"
      : geoRegions.length === 0
        ? "unresolved_references_country_has_no_current_admin1_catalogue"
        : "unresolved_references_absent_from_current_admin1_catalogue",
    geoNamesAdmin1ReferenceReviewNotes: geoNamesAdmin1ReviewNotes[code] || null,
    regionComparisons,
    issues,
    administrativeIntegrityReviewRequired: citiesWithUnknownAdmin1.length > 0,
    geoNamesAdmin1ReferenceReviewRequired: citiesWithUnknownAdmin1.length > 0,
    coverageReviewRequired: issues.some(issue => ![
      "geonames_cities_with_unknown_admin1",
      "geonames_cities_without_admin1",
    ].includes(issue)),
    reviewRequired: issues.length > 0,
  });
}

const summary = {
  generatedAt: new Date().toISOString(),
  auditVersion: 5,
  interpretation: {
    populatedDoesNotMeanComplete: "A populated source is not proof of exhaustive geographic coverage.",
    emptyDoesNotMeanAvailable: "Missing or empty source data is explicitly reported and must never be represented as confirmed coverage.",
    regionMatching: "Region names are compared after Unicode accent folding, case folding and punctuation normalization; unmatched names require review.",
    cityMatching: "City-name comparison is per matched region and uses normalized names. Counts are not a claim that two datasets have identical scope.",
    geoNamesAdmin1Codes: "The GeoNames admin1 code 00 is a general/countrywide assignment, not an unknown subdivision. Empty codes and non-00 codes absent from the region catalogue are reported separately.",
    administrativeIntegrity: "Non-empty, non-00 admin1 references absent from the current GeoNames admin1 catalogue are unresolved source references, not proof that a place is invalid or that a new region should be invented. The report groups affected city records by code and separates countries with no current admin1 catalogue.",
    administrativeIntegrityFollowUp: "Resolve an outdated or unmatched admin1 code only with an authoritative current administrative source or verified geographic containment; otherwise retain it as unresolved.",
    reviewClassification: "Administrative-integrity review and source-coverage review are independent signals. A country can require either or both; reviewRequired remains the backward-compatible union.",
  },
  sources: {
    geoNames: "GeoNames cities500 + admin1CodesASCII",
    countrycitystatejson: "Pinned dependency version from package-lock.json",
  },
  geoNamesManifest: manifest,
  countryCount: report.length,
  countriesRequiringReview: report.filter(country => country.reviewRequired).length,
  countriesWithAdministrativeIntegrityIssues: report.filter(country =>
    country.administrativeIntegrityReviewRequired
  ).map(country => country.countryCode),
  countriesWithUnresolvedGeoNamesAdmin1References: report.filter(country =>
    country.geoNamesAdmin1ReferenceReviewRequired
  ).map(country => country.countryCode),
  countriesRequiringCoverageReview: report.filter(country =>
    country.coverageReviewRequired
  ).map(country => country.countryCode),
  countriesWithoutAnyRegions: report.filter(country =>
    country.geoNamesRegionCount === 0 && country.countrycitystateRegionCount === 0
  ).map(country => country.countryCode),
  countriesWithoutAnyCities: report.filter(country =>
    country.geoNamesCityCount === 0 && country.countrycitystateCityCount === 0
  ).map(country => country.countryCode),
  countriesWithMissingGeoNamesCityFiles: report.filter(country =>
    !country.geoNamesCityFilePresent
  ).map(country => country.countryCode),
  countriesWithGeneralGeoNamesAdmin1: report.filter(country =>
    country.geoNamesCitiesWithGeneralAdmin1 > 0
  ).map(country => country.countryCode),
  countriesWithVerifiedGeoNamesAdmin1Overrides: report.filter(country =>
    country.geoNamesCitiesWithVerifiedAdmin1Overrides > 0
  ).map(country => country.countryCode),
  countriesWithUnknownGeoNamesAdmin1: report.filter(country =>
    country.geoNamesCitiesWithUnknownAdmin1 > 0
  ).map(country => country.countryCode),
  countriesWithDocumentedAdmin1ReviewNotes: report.filter(country =>
    country.geoNamesAdmin1ReferenceReviewNotes
  ).map(country => country.countryCode),
  countries: report,
};

mkdirSync(outputDir, { recursive: true });
const outputPath = join(outputDir, "geography-country-audit.json");
writeFileSync(outputPath, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify({
  output: outputPath,
  auditVersion: summary.auditVersion,
  countryCount: summary.countryCount,
  countriesRequiringReview: summary.countriesRequiringReview,
  countriesWithoutAnyRegions: summary.countriesWithoutAnyRegions,
  countriesWithoutAnyCities: summary.countriesWithoutAnyCities,
  countriesWithMissingGeoNamesCityFiles: summary.countriesWithMissingGeoNamesCityFiles,
  countriesWithUnknownGeoNamesAdmin1: summary.countriesWithUnknownGeoNamesAdmin1,
  countriesWithVerifiedGeoNamesAdmin1Overrides: summary.countriesWithVerifiedGeoNamesAdmin1Overrides,
  countriesWithAdministrativeIntegrityIssues: summary.countriesWithAdministrativeIntegrityIssues,
  countriesRequiringCoverageReview: summary.countriesRequiringCoverageReview,
}, null, 2));
