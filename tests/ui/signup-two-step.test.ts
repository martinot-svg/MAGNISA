import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("MAGNISA signup progression", () => {
  const source = readFileSync("src/app/signup/page.tsx", "utf8");
  const actionSource = readFileSync("src/server/actions/auth.ts", "utf8");
  const styles = readFileSync("src/app/globals.css", "utf8");

  it("separates identity details from password setup", () => {
    expect(source).toContain("Étape 1 sur 2");
    expect(source).toContain("Étape 2 sur 2");
    expect(source).toContain('name="password"');
    expect(source).toContain('name="confirm_password"');
  });

  it("validates identity fields before allowing the password step", () => {
    expect(source).toContain(`querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(":invalid")`);
    expect(source).toContain("invalidField.reportValidity()");
    expect(source).toContain("setStep(2)");
  });

  it("keeps international residence fields in step one and password controls in step two", () => {
    const identityStart = source.indexOf('<fieldset ref={identityFieldsRef}');
    const identityEnd = source.indexOf("</fieldset>", identityStart);
    const passwordStart = source.indexOf('<fieldset hidden={step !== 2}');
    expect(identityStart).toBeGreaterThanOrEqual(0);
    expect(passwordStart).toBeGreaterThan(identityEnd);
    expect(source.indexOf('name="residence_country_iso2"')).toBeGreaterThan(identityStart);
    expect(source.indexOf('name="residence_region_name"')).toBeGreaterThan(identityStart);
    expect(source.indexOf('name="residence_locality_name"')).toBeGreaterThan(identityStart);
    expect(source).toContain('name="residence_region_code"');
  });

  it("offers country-specific mobile prefix options from the selected country metadata", () => {
    expect(source).toContain("getSignupPhonePrefixes(residenceCountry)");
    expect(source).toContain('selectedPhoneCountry?.dialCode === "1" ? "Aucun préfixe mobile distinct" : "—"');
    expect(source).toContain('disabled={!selectedPhoneCountry?.mobilePattern}');
    expect(source).toContain("phonePrefixOptions.map(prefix");
    expect(source).toContain("setPhonePrefix(getSignupPhonePrefixes(country)[0] || \"\")");
    expect(source).toContain("phonePrefixOptions.length === 0");
    expect(source).toContain('getSignupPhoneDialCode(residenceCountry)');
    expect(source).not.toContain('Pays du numéro');
  });

  it("renders country name without dial code and stacks signup selectors row by row", () => {
    expect(source).toContain("selectedResidenceCountryName}");
    expect(source).not.toContain("selectedResidenceCountryName} (+");
    expect(source).not.toContain('<span className="signup-country-iso">+{item.dialCode}</span>');
    expect(source).toContain('aria-label="Indicatif international"');
    expect(source).toContain('name="phone_country" value={residenceCountry}');
    expect(source).not.toContain("<Lock");
    expect(source).not.toContain("lucide-react");
    expect(source).toContain("Préfixe</span>");
    expect(source).toContain('aria-label="Préfixe"');
    expect(styles).toContain(".signup-country-phone-row{");
    expect(styles).toContain(".signup-phone-row-synced{");
    expect(styles).toContain(".signup-residence-grid{");
    expect(styles).toContain("grid-template-columns:minmax(0,1fr);");
  });
  it("uses SVG country flags and removes the lock icon completely from the signup interface", () => {
    expect(source).toContain("flagcdn.com/");
    expect(source).not.toContain("<Lock");
    expect(source).not.toContain("lucide-react");
    expect(source).not.toContain("String.fromCodePoint");
    expect(source).not.toContain("🇲🇬");
    expect(source).not.toContain("🌐");
    expect(source).not.toContain("Indicatif 🔒");
  });

  it("applies the requested desktop row proportions and mobile single-column layout", () => {
    expect(styles).toContain("grid-template-columns:repeat(42,minmax(0,1fr))");
    expect(styles).toContain("column-gap:0");
    expect(styles).toContain("max-width:min(1040px,calc(100% - 48px))");
    expect(styles).toContain("grid-column:1/15;grid-row:1");
    expect(styles).toContain("grid-column:15/29;grid-row:1");
    expect(styles).toContain("grid-column:29/43;grid-row:1");
    expect(styles).toContain("grid-template-columns:minmax(0,.5fr) minmax(0,.5fr) minmax(0,2fr)");
    expect(styles).toContain("grid-column:25/43;grid-row:4");
    expect(styles).toContain("grid-column:1/13;grid-row:4");
    expect(styles).toContain("grid-column:13/25;grid-row:4");
    expect(styles).toContain(".signup-grid .signup-phone-field{grid-column:1/43;grid-row:3}");
    expect(styles).toContain(".signup-grid>.field:has(#signup-birth-date){grid-column:1/22;grid-row:2}");
    expect(styles).toContain(".signup-residence-country-field{grid-column:22/43;grid-row:2}");
    expect(styles).toContain("@media(max-width:768px)");
    expect(styles).toContain("grid-template-columns:minmax(0,1fr)");
  });

  it("keeps searchable dropdown results in a vertical, scrollable single column", () => {
    expect(styles).toContain(".signup-country-options{display:block;width:100%;max-height:250px;overflow-y:auto");
    expect(styles).toContain(".signup-country-options>[role=option]{display:flex;");
    expect(styles).toContain("box-sizing:border-box;width:100%;min-height:38px;margin:0");
    expect(styles).toContain("text-align:left;white-space:nowrap");
    expect(source).toContain('aria-label="Rechercher un pays"');
    expect(source).toContain('aria-label="Rechercher une région"');
    expect(styles).toContain("#locality-suggestions>[role=option]");
    expect(styles).toContain("max-height:250px");
    expect(styles).toContain("position:absolute");
    expect(styles).toContain("z-index:50");
  });

  it("renders every dropdown option on its own full-width left-aligned row", () => {
    expect(source).toContain('className="signup-country-options"');
    expect(source).toContain('className="signup-country-option-flag"');
    expect(source).toContain('<span>{item.name}</span>');
    expect(source).toContain('id="locality-suggestions" role="listbox"');
    expect(source).toContain('id="signup-phone-prefix" name="phone_prefix"');
    expect(source).toContain("<option key={prefix} value={prefix}>");
    expect(styles).toContain(".signup-country-options{display:block;width:100%;max-height:250px;overflow-y:auto");
    expect(styles).toContain(".signup-country-options>[role=option]{display:flex;");
    expect(styles).toContain("box-sizing:border-box;width:100%;min-height:38px;margin:0");
    expect(styles).toContain("text-align:left;white-space:nowrap");
    expect(styles).toContain(".signup-locality-menu #locality-suggestions");
    expect(styles).toContain("position:static;");
    expect(styles).toContain("display:flex;");
    expect(styles).toContain("flex-direction:column;");
    expect(styles).toContain("box-sizing:border-box;width:100%;min-height:46px;margin:0");
    expect(styles).not.toContain(".signup-country-options{display:grid");
    expect(styles).toContain(".signup-country-options{display:flex");
    expect(styles).toContain("flex-direction:column");
    expect(styles).toContain("overflow-x:hidden");
    expect(styles).toContain("overflow-y:auto");
    expect(styles).toContain("overscroll-behavior-x:none");
  });

  it("allows a free-text locality when the catalogue has no matching city or commune", () => {
    expect(source).toContain('<label htmlFor="signup-locality">Ville / Commune</label>');
    expect(source).toContain('aria-label="Rechercher une ville ou une commune"');
    expect(source).toContain('aria-haspopup="listbox" aria-expanded={localityOpen}');
    expect(source).toContain('name="residence_locality_name"');
    expect(source).not.toMatch(/id="signup-locality"[^>]*readOnly/);
    expect(source).toContain('setLocality(value)');
    expect(source).toContain('Utiliser « {localityQuery.trim()} »');
    expect(source).toContain('localityQuery.trim().length >= 2');
    expect(source).toContain('kind: "cities", country: residenceCountry, region, q: localityQuery.trim()');
    expect(source).toContain('const localityOptions = suggestions.filter(item => item.type === "city" || item.type === "commune")');
  });

  it("delegates minimum national phone length to the selected country's metadata", () => {
    expect(actionSource).toContain("phone_national: z.string().regex(/^[0-9]{0,14}$/).optional()");
    expect(actionSource).toContain("normalizeSignupPhone(parsed.data.phone_country");
  });

  it("keeps the existing server action as the only account-creation path", () => {
    expect(source).toContain('<form action={action} className="form" onFocusCapture={event => {');
    expect(source).toContain('}} onSubmit={event => {');
    expect(source).toContain('type="submit"');
    expect(source).toContain("signUp");
  });

  it("keeps the international dial code, prefix and national number on one row on mobile", () => {
    expect(styles).toContain(".auth.authPremium:has(.signup-grid) .signup-phone-row-synced{\n    grid-template-columns:minmax(76px,.7fr) minmax(84px,.8fr) minmax(0,1.7fr)");
    expect(styles).toContain("min-width:0");
    expect(source).toContain('aria-label="Indicatif international"');
    expect(source).toContain('aria-label="Préfixe"');
    expect(source).toContain('name="phone_national"');
    expect(source).toContain('onFocusCapture={event => {');
  });

});


describe("MAGNISA signup mobile identity layout", () => {
  const source = readFileSync("src/app/signup/page.tsx", "utf8");
  const styles = readFileSync("src/app/globals.css", "utf8");

  it("uses transparent example placeholders for surname and given names", () => {
    expect(source).toContain('placeholder="Miranto"');
    expect(source).toContain('placeholder="Mandelo"');
  });

  it("places first name on mobile row two and birth date with residence country on row three", () => {
    expect(styles).toContain(`.signup-grid>.field:nth-child(2){
    grid-column:1/43;
    grid-row:2;`);
    expect(styles).toContain(".signup-grid>.field:has(#signup-birth-date){\n    grid-column:1/22;\n    grid-row:3;");
    expect(styles).toContain(".signup-residence-country-field{\n    grid-column:22/43;\n    grid-row:3;");
  });

  it("keeps locality search results as full-width vertical rows", () => {
    expect(styles).toContain("#locality-suggestions>[role=option]");
    expect(styles).toContain("width:100%;");
    expect(source).toContain('aria-label="Rechercher une ville ou une commune"');
    expect(source).toContain('kind: "cities", country: residenceCountry, region, q: localityQuery.trim()');
  });
});
