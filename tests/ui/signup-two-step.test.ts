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
    expect(source).not.toContain('disabled={residenceCountry !== "MG"}');
  });

  it("renders country name without dial code and stacks signup selectors row by row", () => {
    expect(source).toContain("selectedResidenceCountryName}");
    expect(source).not.toContain("selectedResidenceCountryName} (+");
    expect(source).not.toContain('<span className="signup-country-iso">+{item.dialCode}</span>');
    expect(source).toContain("Indicatif 🔒");
    expect(source).toContain("Préfixe</span>");
    expect(source).toContain('aria-label="Préfixe"');
    expect(styles).toContain(".signup-country-phone-row{");
    expect(styles).toContain(".signup-phone-row-synced{");
    expect(styles).toContain(".signup-residence-grid{");
    expect(styles).toContain("grid-template-columns:minmax(0,1fr);");
  });
  it("delegates minimum national phone length to the selected country's metadata", () => {
    expect(actionSource).toContain("phone_national: z.string().regex(/^[0-9]{0,14}$/).optional()");
    expect(actionSource).toContain("normalizeSignupPhone(parsed.data.phone_country");
  });

  it("keeps the existing server action as the only account-creation path", () => {
    expect(source).toContain('<form action={action} className="form" onSubmit={event => {');
    expect(source).toContain('type="submit"');
    expect(source).toContain("signUp");
  });
});
