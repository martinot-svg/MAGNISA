import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA international residence", () => {
  const signup = readFileSync("src/app/signup/page.tsx", "utf8");
  const action = readFileSync("src/server/actions/auth.ts", "utf8");
  const migration = readFileSync("supabase/migrations/20261130090000_private_user_residence.sql", "utf8");
  const profile = readFileSync("src/app/(app)/mon-profil/page.tsx", "utf8");
  const geographyApi = readFileSync("src/app/api/geography/route.ts", "utf8");

  it("offers a searchable international country selector and separate region/locality fields", () => {
    expect(signup).toContain('name="residence_country_iso2"');
    expect(signup).toContain("filteredResidenceCountries");
    expect(signup).toContain('name="residence_region_name"');
    expect(signup).toContain('name="residence_locality_name"');
  });

  it("filters worldwide locality suggestions by both selected country and administrative region", () => {
    expect(geographyApi).toContain("getCities(country, region)");
    expect(geographyApi).toContain("place.country_code?.toUpperCase() !== country");
    expect(geographyApi).toContain("normalize(place.admin1) !== normalize(region)");
    expect(geographyApi).toContain("geocoding-api.open-meteo.com/v1/search");
    expect(geographyApi).not.toContain('query.length < 2 || country === "MG"');
    expect(geographyApi).toContain('REGISTRATION_REGIONS.find((item) => item.code === selectedRegion)');
  });

  it("supplements Madagascar localities with worldwide city suggestions and keeps country/region filters", () => {
    const localityApi = readFileSync("src/app/api/localities/suggest/route.ts", "utf8");
    expect(localityApi).toContain('place.country_code?.toUpperCase() !== "MG"');
    expect(localityApi).toContain('normalize(place.admin1) !== normalize(region.name)');
    expect(localityApi).toContain("geocoding-api.open-meteo.com/v1/search");
    expect(localityApi).toContain("suggestMadagascarLocalities(regionCode, query, 20)");
    expect(signup).not.toContain("Aucune correspondance dans le catalogue");
    expect(signup).not.toContain("même si elle n'est pas dans le catalogue");
  });

  it("normalizes accented place names without stripping ordinary query letters", () => {
    expect(geographyApi).toContain('  .replace(/[\\u0300-\\u036f]/g, "")');
    expect(geographyApi).not.toContain('  .replace(/[\\\\u0300-\\\\u036f]/g, "")');
  });

  it("keeps locality results in the visible searchable dropdown panel", () => {
    const styles = readFileSync("src/app/globals.css", "utf8");
    expect(styles).toContain(".signup-locality-menu #locality-suggestions");
    expect(styles).toContain("position:static;");
    expect(styles).not.toContain("top:calc(100% + 4px);");
    expect(styles).toContain("display:flex;");
    expect(styles).toContain("flex-direction:column;");
  });

  it("uses exactly one residence-country selector to drive the locked international phone code", () => {
    expect((signup.match(/name="residence_country_iso2"/g) || []).length).toBe(1);
    expect((signup.match(/name="phone_country"/g) || []).length).toBe(1);
    expect(signup).toContain('name="phone_country" value={residenceCountry}');
    expect(signup).toContain('getSignupPhoneDialCode(residenceCountry)');
    expect(signup).toContain('placeholder="Rechercher un pays ou un indicatif…"');
    expect(signup).not.toMatch(/id="signup-residence-country"/);
    expect(signup).not.toMatch(/id="signup-phone-country"/);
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
    expect(fields).toContain("Use");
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
