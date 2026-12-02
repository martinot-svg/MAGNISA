import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA international residence", () => {
  const signup = readFileSync("src/app/signup/page.tsx", "utf8");
  const action = readFileSync("src/server/actions/auth.ts", "utf8");
  const migration = readFileSync("supabase/migrations/20261130090000_private_user_residence.sql", "utf8");
  const profile = readFileSync("src/app/(app)/mon-profil/page.tsx", "utf8");
  const geographyApi = readFileSync("src/app/api/geography/route.ts", "utf8");
  const madagascarLocalityApi = readFileSync("src/app/api/localities/suggest/route.ts", "utf8");

  it("offers a searchable international country selector and separate region/locality fields", () => {
    expect(signup).toContain('name="residence_country_iso2"');
    expect(signup).toContain("filteredResidenceCountries");
    expect(signup).toContain('name="residence_region_name"');
    expect(signup).toContain('name="residence_locality_name"');
  });

  it("filters worldwide locality suggestions by both selected country and administrative region", () => {
    // Sources locales (gazetteer GeoNames) — toujours présentes.
    expect(geographyApi).toContain("getGeoNamesCities(country)");
    expect(geographyApi).toContain("getGeoNamesRegions(country)");
    expect(geographyApi).toContain("place.admin1Code === regionCode");

    // Catalogue bundled en dernier recours.
    expect(geographyApi).toContain("getCities(country, bundledRegionName)");
    expect(geographyApi).toContain("bundledRegionName = matchingBundledRegion || regionName");
    expect(geographyApi).toContain("normalize(name) === normalize(matchingRegion?.name || selectedRegion)");

    // Cas Madagascar résolu via REGISTRATION_REGIONS.
    expect(geographyApi).toContain('country === "MG"');
    expect(geographyApi).toContain("REGISTRATION_REGIONS.find(item => item.code === selectedRegion)");

    // Aucune dépendance à un géocodeur réseau au runtime :
    // les suggestions internationales proviennent des catalogues locaux.
    expect(geographyApi).not.toContain("geocoding-api.open-meteo.com");
    expect(geographyApi).not.toContain("await fetch(");
    expect(geographyApi).toContain("getGeoNamesCities(country)");
    expect(geographyApi).toContain("getCities(country, bundledRegionName)");
    expect(geographyApi).toContain("bundledRegionName = matchingBundledRegion || regionName");
    expect(geographyApi).toContain("normalize(name) === normalize(matchingRegion?.name || selectedRegion)");
  });

  it("supplements Madagascar localities with worldwide city suggestions and keeps country/region filters", () => {
    // Source locale GeoNames filtrée par région administrative.
    expect(madagascarLocalityApi).toContain('getGeoNamesCities("MG")');
    expect(madagascarLocalityApi).toContain("normalize(place.admin1Name) !== normalize(region.name)");

    // Catalogue local malgache.
    expect(madagascarLocalityApi).toContain("suggestMadagascarLocalities(regionCode, query)");
    expect(madagascarLocalityApi).not.toContain("suggestMadagascarLocalities(regionCode, query, 5000)");

    // Le catalogue malgache et GeoNames sont locaux : aucun appel réseau.
    expect(madagascarLocalityApi).not.toContain("geocoding-api.open-meteo.com");
    expect(madagascarLocalityApi).not.toContain("await fetch(");
    expect(madagascarLocalityApi).toContain('normalize(place.admin1Name) !== normalize(region.name)');
    expect(madagascarLocalityApi).not.toContain('if (query.length === 1)');
    expect(geographyApi).not.toContain('if (query.length === 1)');
    expect(signup).not.toContain('localityQuery.trim().length === 1');
    expect(madagascarLocalityApi).toContain('type: "city"');

    // Les anciens textes d'aide trompeurs ont été retirés de l'UI.
    expect(signup).not.toContain("Aucune correspondance dans le catalogue");
    expect(signup).not.toContain("même si elle n'est pas dans le catalogue");
  });

  it("normalizes accented place names without stripping ordinary query letters", () => {
    expect(geographyApi).toContain('  .replace(/[\\u0300-\\u036f]/g, "")');
    expect(geographyApi).not.toContain('  .replace(/[\\\\u0300-\\\\u036f]/g, "")');
  });

  it("loads the initial locality catalogue when the field opens without text", () => {
    expect(signup).toContain("if (!localityOpen || !region)");
    expect(signup).not.toContain("!localityOpen || !region || localityQuery.trim().length < 2");
    expect(madagascarLocalityApi).not.toContain("if (query.length < 2)");
    expect(geographyApi).toContain("if (!selectedRegion)");
    expect(geographyApi).not.toContain("if (!selectedRegion || query.length < 2)");
    const catalogue = readFileSync("src/lib/geo/madagascar-localities.ts", "utf8");
    expect(catalogue).toContain("if (!q || communeName.includes(q))");
    expect(catalogue).toContain("limit = Number.MAX_SAFE_INTEGER");
    expect(signup).toContain("Aucune ville ou commune trouvée pour cette région.");
  });

  it("allows one-character partial locality searches after the initial list", () => {
    expect(madagascarLocalityApi).toContain("suggestMadagascarLocalities(regionCode, query)");
    expect(madagascarLocalityApi).not.toContain("suggestMadagascarLocalities(regionCode, query, 5000)");
    expect(geographyApi).toContain("(needle && !normalize(place.name).includes(needle))");
  });

  it("keeps locality results in the visible searchable dropdown panel", () => {
    const styles = readFileSync("src/app/globals.css", "utf8");
    expect(styles).toContain(".signup-locality-menu #locality-suggestions");
    expect(styles).toContain("position:static;");
    expect(styles).not.toContain("top:calc(100% + 4px);");
    expect(styles).toContain("display:flex;");
    expect(styles).toContain("flex-direction:column;");
  });

  it("synchronizes the mobile phone country and dial code with residence country", () => {
    expect((signup.match(/name="residence_country_iso2"/g) || []).length).toBe(1);
    expect((signup.match(/name="phone_country"/g) || []).length).toBe(1);
    expect(signup).toContain('name="phone_country" value={residenceCountry}');
    expect(signup).toContain('getSignupPhoneDialCode(residenceCountry)');
    expect(signup).toContain('getSignupPhonePrefixes(residenceCountry)');
    expect(signup).not.toContain('Pays du numéro');
    expect(signup).not.toContain('setPhoneCountry');
  });


  it("accepts a user-entered locality without requiring a catalogue reference", () => {
    expect(action).toContain('residence_locality_name: z.string().trim().min(2).max(160)');
    expect(action).toContain('const validated = chosen?.name.toLocaleLowerCase("fr") === normalizedPlace ? chosen : null;');
    expect(action).toContain('p_locality_name: parsed.data.residence_locality_name');
    expect(action).toContain('p_locality_ref: validated?.ref || null');
    expect(action).not.toContain('if (!validated) return');
  });

  it("stores residence separately and does not confuse it with immutable registration origin", () => {
    expect(action).toContain('register_magnisa_signup_residence');
    expect(action).not.toContain('register_magnisa_signup_location');
    expect(migration).toContain("private.magnisa_user_residence");
    expect(migration).toContain("User-editable residence data, separate from immutable private registration origin");
  });

  it("reuses the shared worldwide geography selector in the editable profile residence form", () => {
    const fields = readFileSync("src/components/geographic-address-fields.tsx", "utf8");
    expect(profile).toContain("GeographicAddressFields");
    expect(fields).toContain("/api/geography?kind=regions");
    expect(fields).toContain('new URLSearchParams({ kind: "cities", country, region');
    expect(fields).toContain('new URLSearchParams({ region, q: localityQuery.trim() })');
  });

  it("keeps residence private and provides authenticated own-record read/update RPCs", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("get_magnisa_user_residence");
    expect(migration).toContain("update_magnisa_user_residence");
    expect(migration).toContain("auth.uid()");
    expect(profile).toContain('get_magnisa_user_residence');
    expect(profile).toContain('update_magnisa_user_residence');
  });
});