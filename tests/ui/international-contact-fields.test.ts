import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("shared international contact fields", () => {
  const phone = readFileSync("src/components/international-phone-input.tsx", "utf8");
  const metadata = readFileSync("src/lib/auth/phone.ts", "utf8");

  it("uses the international country metadata and stores a normalized E.164 value", () => {
    expect(phone).toContain('import { SIGNUP_PHONE_COUNTRIES, getSignupPhoneDialCode } from "@/lib/auth/phone"');
    expect(phone).toContain('`+${selected.dialCode}${normalizedNational}`');
    expect(phone).toContain('name={name} value={e164}');
    expect(metadata).toContain("SIGNUP_PHONE_COUNTRIES");
  });

  it("does not incorrectly restrict general contact numbers to mobile-only prefixes", () => {
    expect(phone).not.toContain("normalizeSignupPhone");
    expect(phone).toContain("La validation du numéro dépend du pays et de son usage.");
  });

  it("preserves disabled permissions and supports composed form state", () => {
    expect(phone).toContain("disabled={disabled}");
    expect(phone).toContain("maxNationalLength = selected ? Math.max(0, 15 - selected.dialCode.length) : 14");
    expect(phone).toContain("onValueChange?.(");
  });

  it("shares residence country for generic forms and fixes organization phone metadata to Madagascar", () => {
    const context = readFileSync("src/components/residence-country-context.tsx", "utf8");
    const address = readFileSync("src/components/geographic-address-fields.tsx", "utf8");
    const clients = readFileSync("src/app/(app)/clients/page.tsx", "utf8");
    const settings = readFileSync("src/app/(app)/parametres/page.tsx", "utf8");
    const smie = readFileSync("src/components/smie-partner-fields.tsx", "utf8");
    const wizard = readFileSync("src/components/company-creation-wizard.tsx", "utf8");
    expect(context).toContain("ResidenceCountryProvider");
    expect(phone).toContain("useResidenceCountry()");
    expect(phone).toContain("isResidenceSynced");
    expect(phone).toContain('aria-label="Indicatif international"');
    expect(address).toContain("useResidenceCountry()");
    expect(address).toContain("onBlurCapture={event =>");
    expect(clients).toContain("<ResidenceCountryProvider initialCountry=\"MG\">");
    expect(settings).toContain("<ResidenceCountryProvider initialCountry=\"MG\">");
    expect(smie).toContain("return <ResidenceCountryProvider initialCountry={defaultCountry || \"MG\"}>");
    expect(wizard).toContain('countryCode="MG"');
    expect(wizard).not.toContain("countryCode={details.country}");
  });

  it("is reused by client, prospect, company settings, company onboarding and SMIE forms", () => {
    const paths = [
      "src/app/(app)/clients/page.tsx",
      "src/app/(app)/prospects/page.tsx",
      "src/app/(app)/parametres/page.tsx",
      "src/components/company-creation-wizard.tsx",
      "src/components/smie-partner-fields.tsx",
    ];
    for (const path of paths) {
      expect(readFileSync(path, "utf8"), path).toContain("InternationalPhoneInput");
    }
  });
});
