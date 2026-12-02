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
