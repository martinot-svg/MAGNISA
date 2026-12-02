import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { join } from "node:path";

const outputDir = join(process.cwd(), "src/lib/geo/geonames");
if (!process.argv.includes("--refresh")) {
  try {
    const manifest = JSON.parse(await readFile(join(outputDir, "manifest.json"), "utf8"));
    await access(join(outputDir, "regions.json.gz"));
    if (manifest.cityCount > 0) {
      console.log(`Using existing GeoNames catalogue: ${manifest.cityCount} places across ${manifest.countryCount} countries.`);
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
  const admin1Name = admin1Code ? admin1Names.get(country + "." + admin1Code) : undefined;
  if (!citiesByCountry.has(country)) citiesByCountry.set(country, []);
  citiesByCountry.get(country).push({
    id: Number(id),
    name,
    latitude: Number(latitude),
    longitude: Number(longitude),
    admin1Code,
    admin1Name: admin1Name || "",
    admin2Code: admin2Code || "",
    population: Number(population) || 0,
    featureCode,
  });
}

await mkdir(outputDir, { recursive: true });
let totalCities = 0;
for (const [country, cities] of citiesByCountry) {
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
  cityCount: totalCities,
  license: "CC BY 4.0",
  attribution: "GeoNames (https://www.geonames.org/)",
}, null, 2) + "\n");
console.log(`GeoNames catalogue prepared: ${totalCities} populated places across ${citiesByCountry.size} countries.`);
