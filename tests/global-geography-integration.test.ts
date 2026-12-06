import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Worldwide geographic address integration", () => {
  const fields = readFileSync("src/components/geographic-address-fields.tsx", "utf8");
  const scopedFields = readFileSync("src/components/scoped-business-address-fields.tsx", "utf8");
  const suppliers = readFileSync("src/app/(app)/fournisseurs/page.tsx", "utf8");
  const payroll = readFileSync("src/app/(app)/paie/page.tsx", "utf8");
  const bankFields = readFileSync("src/components/financial-account-creation-fields.tsx", "utf8");
  const treasury = readFileSync("src/app/(app)/tresorerie/page.tsx", "utf8");
  const clients = readFileSync("src/app/(app)/clients/page.tsx", "utf8");
  const client = readFileSync("src/app/(app)/clients/[id]/page.tsx", "utf8");
  const settings = readFileSync("src/app/(app)/parametres/page.tsx", "utf8");
  const wizard = readFileSync("src/components/company-creation-wizard.tsx", "utf8");
  const schema = readFileSync("src/lib/company/onboarding-schema.ts", "utf8");
  const action = readFileSync("src/server/actions/company-onboarding.ts", "utf8");
  const migration = readFileSync("supabase/migrations/20261201100000_global_company_onboarding_geography.sql", "utf8");
  const organizationScopeMigration = readFileSync("supabase/migrations/20261206110000_madagascar_only_organization_onboarding.sql", "utf8");
  const geographyRoute = readFileSync("src/app/api/geography/route.ts", "utf8");
  const signup = readFileSync("src/app/signup/page.tsx", "utf8");
  const geographyAudit = readFileSync("scripts/geo/audit-country-catalogues.mjs", "utf8");

  it("loads the complete country catalogue and synchronizes phone metadata with residence country", () => {
    expect(geographyRoute).toContain('kind === "countries"');
    expect(geographyRoute).toContain("getCountries()");
    expect(fields).toContain('/api/geography?kind=countries');
    expect(wizard).not.toContain('/api/geography?kind=countries');
    expect(signup).toContain('/api/geography?kind=countries');
    expect(signup).toContain('name="phone_country" value={residenceCountry}');
    expect(signup).toContain('getSignupPhoneDialCode(residenceCountry)');
    expect(signup).toContain('getSignupPhonePrefixes(residenceCountry)');
    expect(signup).not.toContain('value={phoneCountry} onChange');
  });

  it("uses isolated address controls for scoped business forms and preserves out-of-scope settings", () => {
    expect(clients).toContain('<ScopedBusinessAddressFields addressName="address"');
    expect(client).toContain('<ScopedBusinessAddressFields addressName="address"');
    expect(settings).toContain('<GeographicAddressFields addressName="address"');
    expect(settings).toContain('countryLocked');
    expect(fields).toContain('countryLocked = false');
    expect(fields).toContain('if (countryLocked) return;');
    expect(fields).toContain('{ iso2: "MG", name: "Madagascar" }');
    expect(fields).toContain('value="Madagascar" readOnly');
    expect(fields).toContain('matchedCountry.iso2 !== "MG"');
    expect(fields).toContain('name={addressName} value={combinedAddress}');
    expect(fields).toContain("defaultAddress");
    expect(scopedFields).toContain("Quartier");
    expect(scopedFields).toContain("Adresse détaillée");
    expect(scopedFields).toContain("Rue : Besarety, Bâtiment : Immeuble Trimobe, Repère");
    expect(suppliers).toContain('<ScopedBusinessAddressFields addressName="address"');
    expect(payroll).toContain('<ScopedBusinessAddressFields addressName="employee_address"');
    expect(bankFields).toContain('<ScopedBusinessAddressFields addressName="bank_address"');
    expect(treasury).toContain('address:field("bank_address")');
    expect(readFileSync("supabase/migrations/20261202110000_employee_business_address.sql", "utf8")).toContain("add column if not exists address text");
  });

  it("persists SMIE country, region and locality on create, edit and duplicate", () => {
    const smie = readFileSync("src/components/smie-partner-fields.tsx", "utf8");
    const payrollSettings = readFileSync("src/app/(app)/paie/parametres/page.tsx", "utf8");
    const migration = readFileSync("supabase/migrations/20261202130000_payroll_rule_sets_smie_geography.sql", "utf8");
    expect(smie).toContain('countryName="smie_country_iso2"');
    expect(smie).toContain('regionName="smie_region_name"');
    expect(smie).toContain('localityName="smie_locality_name"');
    expect(smie).toContain("defaultRegion={defaultRegion || \"\"}");
    expect(smie).toContain("defaultCountry={defaultCountry || \"MG\"}");
    expect(payrollSettings).toContain("defaultRegion={r.smie_region_name||\"\"}");
    expect(payrollSettings).toContain("defaultLocality={r.smie_locality_name||\"\"}");
    expect(payrollSettings).toContain("smie_country_iso2:2");
    expect(payrollSettings).toContain("smie_region_name:120");
    expect(payrollSettings).toContain("smie_locality_name:160");
    expect(payrollSettings).toContain("!/^\\d{4}-\\d{2}-\\d{2}$/");
    expect(payrollSettings).toContain('"smie_country_iso2","smie_region_name","smie_locality_name"');
    expect(migration).toContain("add column if not exists smie_country_iso2 text");
    expect(migration).toContain("add column if not exists smie_region_name text");
    expect(migration).toContain("add column if not exists smie_locality_name text");
  });

  it("keeps geography dropdowns vertical and exposes all locality types without mandatory search", () => {
    const localityCatalog = readFileSync("src/lib/geo/madagascar-localities.ts", "utf8");
    const localityTests = readFileSync("src/lib/geo/madagascar-localities.test.ts", "utf8");
    const scoped = readFileSync("src/components/scoped-business-address-fields.tsx", "utf8");
    const styles = readFileSync("src/app/globals.css", "utf8");
    const localityRoute = readFileSync("src/app/api/localities/suggest/route.ts", "utf8");
    expect(localityCatalog).toContain('if (!q || placeName.includes(q))');
    expect(localityCatalog).toContain("limit = Number.MAX_SAFE_INTEGER");
    expect(localityRoute).toContain("suggestMadagascarLocalities(regionCode, query)");
    expect(localityRoute).not.toContain("suggestMadagascarLocalities(regionCode, query, 5000)");
    expect(styles).not.toContain("\\n\\n/* Final shared picker constraints");
    expect(fields).toContain("suggestions.map(item=>");
    expect(fields).not.toContain('suggestions.filter(item=>item.type==="city" || item.type==="commune")');
    expect(scoped).toContain("suggestions.map((item, index) => (");
    expect(scoped).not.toContain('suggestions.filter(item => !item.type || item.type === "city" || item.type === "commune")');
    expect(wizard).toContain('onFocus={()=>setLocalityOpen(true)}');
    expect(wizard).toContain('style={{ position: "relative", minWidth: 0 }}');
    expect(fields).toContain('style={{ position: "relative", minWidth: 0 }}');
    expect(styles).toContain("overflow-x: hidden");
    expect(styles).toContain("overflow-y: auto");
    expect(styles).toContain("touch-action: pan-y");
    expect(styles).toContain("overscroll-behavior-x: none");
    expect(localityTests).toContain("returns the complete catalogue for every one of the 24 regions");
  });

  it("keeps organization geography restricted to Madagascar while retaining worldwide counterpart address controls", () => {
    expect(wizard).toContain('/api/geography?kind=regions&country=MG');
    expect(wizard).toContain('/api/localities/suggest?');
    expect(wizard).not.toContain('/api/geography?kind=countries');
    expect(wizard).not.toContain('kind:"cities",country:details.country');
    expect(wizard).toContain('value="Madagascar" readOnly');
    expect(wizard).toContain('value="Ariary malgache (MGA)" readOnly');
    expect(fields).toContain('new URLSearchParams({ kind: "cities", country, region');
    expect(scopedFields).toContain('/api/geography?kind=countries');
    expect(scopedFields).toContain('/api/geography?kind=regions&country=');
    expect(scopedFields).toContain('new URLSearchParams({ kind: "cities", country, region, q: locality })');
    expect(scopedFields).toContain('Quartier : ');
    expect(scopedFields).toContain('Adresse détaillée : ');
    expect(fields).toContain('if (!localityOpen || !region) { setSuggestions([]); setLoading(false); return; }');
    expect(fields).not.toContain('localityQuery.trim().length === 1');
    expect(wizard).toContain('const [localityOpen,setLocalityOpen] = useState(false);');
    expect(wizard).toContain('onFocus={()=>setLocalityOpen(true)}');
    expect(wizard).toContain('setLocalityOpen(true);');
    expect(wizard).not.toContain('details.localityName.trim().length<2 || details.localityRef');
    expect(geographyRoute).not.toContain('if (query.length === 1)');
    expect(readFileSync("src/app/api/localities/suggest/route.ts", "utf8")).not.toContain('if (query.length === 1)');
  });

  it("builds a locally bundled, licensed GeoNames city catalogue without runtime geocoding calls", () => {
    const builder = readFileSync("scripts/geo/prepare-geonames-cities.mjs", "utf8");
    const catalog = readFileSync("src/lib/geo/geonames-catalog.ts", "utf8");
    const localityRoute = readFileSync("src/app/api/localities/suggest/route.ts", "utf8");
    expect(builder).toContain("cities500.zip");
    expect(builder).toContain("admin1CodesASCII.txt");
    expect(builder).toContain('import { getCountries } from "countrycitystatejson"');
    expect(builder).toContain("const countryCodes = [...new Set(getCountries()");
    expect(builder).toContain("const cities = citiesByCountry.get(country) || []");
    expect(builder).toContain("cityCatalogueFileCount: countryCodes.length");
    expect(builder).toContain("latitude: Number(latitude)");
    expect(builder).toContain("longitude: Number(longitude)");
    expect(builder).toContain("CC BY 4.0");
    expect(catalog).toContain("cities-${code}.json.gz");
    expect(geographyRoute).toContain("getGeoNamesCities(country)");
    expect(geographyRoute).toContain("place.admin1Code === regionCode");
    expect(geographyRoute).toContain("normalize(matchingRegion?.name || selectedRegion)");
    expect(geographyRoute).toContain("getCities(country, bundledRegionName)");
    expect(localityRoute).toContain('getGeoNamesCities("MG")');
    expect(geographyRoute).not.toContain("geocoding-api.open-meteo.com");
    expect(localityRoute).not.toContain("geocoding-api.open-meteo.com");
  });

  it("applies only source-verified remappings for obsolete GeoNames admin1 references", () => {
    const builder = readFileSync("scripts/geo/prepare-geonames-cities.mjs", "utf8");
    const audit = readFileSync("scripts/geo/audit-country-catalogues.mjs", "utf8");
    const catalog = readFileSync("src/lib/geo/geonames-catalog.ts", "utf8");
    for (const id of ["13608014", "13608505", "11048860", "11048861", "3422683", "179965", "7729812", "787444", "789963", "1566960"]) {
      expect(builder).toContain(`[${id},`);
    }
    expect(builder).toContain("verifiedAdmin1Overrides");
    expect(builder).toContain("admin1SourceCode: admin1Code || \"\"");
    expect(builder).toContain("admin1OverrideSource: verifiedOverride.source");
    expect(builder).toContain("points to missing region");
    expect(audit).toContain("geoNamesVerifiedAdmin1OverrideDetails");
    expect(audit).toContain("resolvedAdmin1Code: city.admin1Code");
    expect(catalog).toContain("admin1OverrideSource?: string");
  });

  it("retains typed GeoNames coordinates for future administrative containment checks", () => {
    const builder = readFileSync("scripts/geo/prepare-geonames-cities.mjs", "utf8");
    const catalog = readFileSync("src/lib/geo/geonames-catalog.ts", "utf8");
    const audit = readFileSync("scripts/geo/audit-country-catalogues.mjs", "utf8");
    expect(builder).toContain("latitude: Number(latitude)");
    expect(builder).toContain("longitude: Number(longitude)");
    expect(catalog).toContain("latitude?: number");
    expect(catalog).toContain("longitude?: number");
    expect(audit).toContain("latitude: city.latitude");
    expect(audit).toContain("longitude: city.longitude");
    expect(audit).toContain("auditVersion: 5");
  });

  it("enforces Madagascar and MGA for organization creation without restricting foreign customers and suppliers", () => {
    expect(schema).toContain('country: z.literal("MG"');
    expect(schema).toContain('currency: z.literal("MGA"');
    expect(schema).toContain('regionCode: z.string().trim().min(1).max(120');
    expect(schema).toContain('neighborhood: z.string().trim().max(160).default("")');
    expect(action).toContain('country: "MG" as const');
    expect(action).toContain('currency: "MGA" as const');
    expect(action).toContain('resolveLocality(input.localityRef, input.regionCode)');
    expect(organizationScopeMigration).toContain("v_country <> 'MG'");
    expect(organizationScopeMigration).toContain("v_currency <> 'MGA'");
    expect(organizationScopeMigration).toContain("upper(trim(coalesce(p_currency, ''))) <> 'MGA'");
    expect(organizationScopeMigration).toContain("public.has_magnisa_signup_age_check()");
    expect(organizationScopeMigration).toContain("CHECK (currency = 'MGA')");
    expect(organizationScopeMigration).toContain("company_settings_onboarding_country_mg_only");
    expect(migration).toContain("v_country !~ '^[A-Z]{2}$'");
    expect(scopedFields).toContain('/api/geography?kind=countries');
    expect(fields).toContain('new URLSearchParams({ kind: "cities", country, region');
  });

  it("classifies unresolved GeoNames admin1 references without implying they exist in the current catalogue", () => {
    expect(geographyAudit).toContain('"all_references_resolve"');
    expect(geographyAudit).toContain('"unresolved_references_absent_from_current_admin1_catalogue"');
    expect(geographyAudit).toContain('"unresolved_references_country_has_no_current_admin1_catalogue"');
    expect(geographyAudit).toContain("absentFromCurrentRegionCatalogue: true");
    expect(geographyAudit).toContain("countryHasNoCurrentAdmin1Regions: geoRegions.length === 0");
    expect(geographyAudit).toContain('city.admin1Code !== "00"');
    expect(geographyAudit).toContain("latitude: city.latitude");
    expect(geographyAudit).toContain("longitude: city.longitude");
    expect(geographyAudit).toContain("auditVersion: 5");
  });

  it("documents why the remaining admin1 references are not automatically remapped", () => {
    expect(geographyAudit).toContain("geoNamesAdmin1ReferenceReviewNotes");
    expect(geographyAudit).toContain("candidate_region_not_proven_for_exact_locality");
    expect(geographyAudit).toContain("territorial_status_requires_explicit_country_policy");
    expect(geographyAudit).toContain("legacy_code_not_equivalent_to_current_parish_catalogue");
    expect(geographyAudit).toContain("legacy_cdc_codes_not_verified_against_current_locality_boundaries");
    expect(geographyAudit).toContain("countriesWithDocumentedAdmin1ReviewNotes");
    expect(geographyAudit).toContain("auditVersion: 5");
    expect(geographyAudit).toContain("https://www.gouv.ci/doc/");
    expect(geographyAudit).toContain("https://www.cdc.gov.sg/about-us/five-districts/");
    expect(geographyAudit).toContain("https://www.ura.gov.sg/land-planning/master-plan/master-plan-2025/regional-plans/");
  });

  it("stores the fixed Madagascar country, region and locality in the company address", () => {
    expect(wizard).toContain('address: [details.neighborhood ? "Quartier : " + details.neighborhood');
    expect(wizard).toContain('"Madagascar"].filter(Boolean).join(", ")');
    expect(wizard).toContain('country: "MG", currency: "MGA"');
  });
});
