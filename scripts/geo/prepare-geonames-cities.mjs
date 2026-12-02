import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { join } from "node:path";
import { getCountries } from "countrycitystatejson";

const outputDir = join(process.cwd(), "src/lib/geo/geonames");
const countryCodes = [...new Set(getCountries()
  .map(country => country.shortName)
  .filter(code => /^[A-Z]{2}$/.test(code || "")))].sort();

if (!process.argv.includes("--refresh")) {
  try {
    const manifest = JSON.parse(await readFile(join(outputDir, "manifest.json"), "utf8"));
    await access(join(outputDir, "regions.json.gz"));
    const catalogueFiles = await Promise.all(countryCodes.map(country =>
      access(join(outputDir, `cities-${country}.json.gz`)).then(() => true, () => false)
    ));
    const cataloguesComplete = manifest.cityCatalogueFileCount === countryCodes.length &&
      catalogueFiles.every(Boolean);
    if (cataloguesComplete) {
      console.log(`Using existing GeoNames catalogue: ${manifest.cityCount} places across ${manifest.countryCount} countries (${manifest.cityCatalogueFileCount} country catalogues).`);
      process.exit(0);
    }
  } catch {
    // Generate the catalogue when a local checkout has no prepared dataset.
  }
}
const sources = {
  cities: "https://download.geonames.org/export/dump/cities500.zip",
  admin1: "https://download.geonames.org/export/dump/admin1CodesASCII.txt",
};

// Curated, source-verified remappings for GeoNames records that still carry
// obsolete first-level codes. Keep the original code and evidence on each
// record so every correction remains auditable. Do not infer from names alone.
const verifiedAdmin1Overrides = new Map([
  [13608014, { admin1Code: "CUB", admin1Name: "Cubango", source: "https://minea.gov.ao/media/uploads/Lei_14_24_de_5_de_Setembro_Cubango_1555887991.pdf" }],
  [13608505, { admin1Code: "CUB", admin1Name: "Cubango", source: "https://c2a.portais.gov.ao/uploads/Lei_14_24_de_5_de_Setembro_Cubango_1555887991.pdf" }],
  [11048860, { admin1Code: "46", admin1Name: "Amhara", source: "https://www.sciencepublishinggroup.com/article/10.11648/j.ri.20260202.11" }],
  [11048861, { admin1Code: "46", admin1Name: "Amhara", source: "https://www.anrsbopd.gov.et/wp-content/uploads/2024/11/2015-abstract-data-la-1.pdf" }],
  [3422683, { admin1Code: "11839534", admin1Name: "Qeqertalik", source: "https://qeqertalik.cowiplan.dk/en/municipal-plan-2025-2037/plans-for-towns-and-settlements/kangaatsiaq/" }],
  [179965, { admin1Code: "34", admin1Name: "Marsabit", source: "https://maarifa.cog.go.ke/sites/default/files/2026-02/2015-County-Statistical-Abstracts-Marsabit.pdf" }],
  [7729812, { admin1Code: "10", admin1Name: "Baringo", source: "https://kmhfr.health.go.ke/public/facilities/d83261dd-a428-4127-a671-ef87f0e589e6" }],
  [787444, { admin1Code: "D7", admin1Name: "Kumanovo", source: "https://ipard.gov.mk/wp-content/uploads/2019/03/Annex-5_List-of-local-administrative-units-eligible-under-Investments-in-rural-public-infrastructure-measure.pdf" }],
  [789963, { admin1Code: "C9", admin1Name: "Chashka", source: "https://caska.gov.mk/%D0%BE%D1%81%D0%BD%D0%BE%D0%B2%D0%BD%D0%B8-%D0%BF%D0%BE%D0%B4%D0%B0%D1%82%D0%BE%D1%86%D0%B8/" }],
  [1566960, { admin1Code: "48", admin1Name: "Da Nang City", source: "https://www.vietnamplus.vn/94-don-vi-hanh-chinh-cap-xa-cua-thanh-pho-da-nang-nam-2025-post1045464.vnp" }],
]);

async function download(url) {
  const response = await fetch(url, { headers: { "user-agent": "MAGNISA-geography-catalogue/1.0" } });
  if (!response.ok) throw new Error(`GeoNames download failed (${response.status}): ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

const [archive, admin1Text] = await Promise.all([
  download(sources.cities),
  download(sources.admin1).then(bytes => new TextDecoder("utf-8").decode(bytes)),
]);

const admin1Names = new Map();
const regionsByCountry = new Map();
for (const line of admin1Text.split(/\r?\n/)) {
  if (!line || line.startsWith("#")) continue;
  const [code, name] = line.split("\t");
  if (!code || !name) continue;
  const separator = code.indexOf(".");
  if (separator < 2) continue;
  const country = code.slice(0, separator).toUpperCase();
  const subdivision = code.slice(separator + 1);
  admin1Names.set(code, name);
  if (!regionsByCountry.has(country)) regionsByCountry.set(country, []);
  regionsByCountry.get(country).push({ code: subdivision, name });
}

const files = unzipSync(archive);
const dataFile = Object.entries(files).find(([name]) => /cities500\.txt$/i.test(name));
if (!dataFile) throw new Error("GeoNames cities500 archive does not contain cities500.txt");
const cityText = new TextDecoder("utf-8").decode(dataFile[1]);
const citiesByCountry = new Map();
const seen = new Set();
for (const line of cityText.split(/\r?\n/)) {
  if (!line) continue;
  const fields = line.split("\t");
  if (fields.length < 19) continue;
  const [id, name, , , latitude, longitude, featureClass, featureCode, countryCode, , admin1Code, admin2Code, , , population] = fields;
  const country = (countryCode || "").toUpperCase();
  if (!/^([A-Z]{2})$/.test(country) || featureClass !== "P" ||
      !featureCode?.startsWith("PPL") || featureCode === "PPLX" || !name) continue;
  const uniqueKey = country + ":" + id;
  if (seen.has(uniqueKey)) continue;
  seen.add(uniqueKey);
  const sourceAdmin1Name = admin1Code ? admin1Names.get(country + "." + admin1Code) : undefined;
  const verifiedOverride = verifiedAdmin1Overrides.get(Number(id));
  if (verifiedOverride && !regionsByCountry.get(country)?.some(region => region.code === verifiedOverride.admin1Code)) {
    throw new Error(`Verified GeoNames admin1 override for ${id} points to missing region ${country}.${verifiedOverride.admin1Code}`);
  }
  if (!citiesByCountry.has(country)) citiesByCountry.set(country, []);
  citiesByCountry.get(country).push({
    id: Number(id),
    name,
    latitude: Number(latitude),
    longitude: Number(longitude),
    admin1Code: verifiedOverride?.admin1Code || admin1Code,
    admin1Name: verifiedOverride?.admin1Name || sourceAdmin1Name || "",
    ...(verifiedOverride ? {
      admin1SourceCode: admin1Code || "",
      admin1OverrideSource: verifiedOverride.source,
    } : {}),
    admin2Code: admin2Code || "",
    population: Number(population) || 0,
    featureCode,
  });
}

await mkdir(outputDir, { recursive: true });
let totalCities = 0;
// Emit an explicit catalogue for every ISO country, including [] when the
// cities500 source contains no qualifying populated place for that country.
// This distinguishes a verified empty result from a missing generated file.
for (const country of countryCodes) {
  const cities = citiesByCountry.get(country) || [];
  cities.sort((a, b) => a.name.localeCompare(b.name, "en") || b.population - a.population);
  totalCities += cities.length;
  await writeFile(join(outputDir, `cities-${country}.json.gz`), gzipSync(Buffer.from(JSON.stringify(cities))));
}
for (const [country, regions] of regionsByCountry) {
  const unique = new Map(regions.map(region => [region.code, region]));
  regionsByCountry.set(country, [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, "en")));
}
await writeFile(join(outputDir, "regions.json.gz"), gzipSync(Buffer.from(JSON.stringify(Object.fromEntries(regionsByCountry)))));
await writeFile(join(outputDir, "manifest.json"), JSON.stringify({
  source: "GeoNames",
  sourceUrl: "https://www.geonames.org/",
  dataset: "cities500",
  generatedAt: new Date().toISOString(),
  countryCount: citiesByCountry.size,
  cityCatalogueFileCount: countryCodes.length,
  cityCount: totalCities,
  license: "CC BY 4.0",
  attribution: "GeoNames (https://www.geonames.org/)",
}, null, 2) + "\n");
console.log(`GeoNames catalogue prepared: ${totalCities} populated places across ${citiesByCountry.size} countries.`);
