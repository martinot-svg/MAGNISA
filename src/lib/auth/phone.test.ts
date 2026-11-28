import { describe, expect, it } from "vitest";
import {
  MADAGASCAR_PHONE_PREFIXES,
  SIGNUP_PHONE_COUNTRIES,
  getSignupPhoneDialCode,
  getSignupPhonePrefixes,
  normalizeSignupPhone,
} from "./phone";

describe("MAGNISA international signup phone validation", () => {
  it("loads the international territory catalogue and calling codes", () => {
    expect(SIGNUP_PHONE_COUNTRIES.length).toBeGreaterThanOrEqual(240);
    expect(getSignupPhoneDialCode("MG")).toBe("261");
    expect(getSignupPhoneDialCode("FR")).toBe("33");
    expect(getSignupPhoneDialCode("US")).toBe("1");
    expect(getSignupPhoneDialCode("CA")).toBe("1");
  });

  it("derives country-specific two-digit mobile prefixes from the libphonenumber patterns", () => {
    expect(getSignupPhonePrefixes("MG")).toEqual(["32","33","34","35","36","37","38","39"]);
    expect(getSignupPhonePrefixes("FR")).toContain("60");
    expect(getSignupPhonePrefixes("FR")).toContain("79");
    expect(getSignupPhonePrefixes("DE")).toEqual(["15","16","17"]);
    expect(getSignupPhonePrefixes("GB")).toEqual(["71","72","73","74","75","77","78","79"]);
    expect(getSignupPhonePrefixes("US")).toEqual([]);
    expect(getSignupPhonePrefixes("CA")).toEqual([]);
    expect(getSignupPhonePrefixes("IN").length).toBeGreaterThan(20);
  });

  it("derives mobile prefixes where the numbering plan distinguishes them", () => {
    for (const country of SIGNUP_PHONE_COUNTRIES) {
      const prefixes = getSignupPhonePrefixes(country.iso2);
      if (country.dialCode === "1") {
        // NANP countries do not have separate mobile-only national prefixes.
        expect(prefixes, country.iso2).toEqual([]);
      } else if (country.mobilePattern) {
        expect(prefixes.length, country.iso2).toBeGreaterThan(0);
        expect(prefixes.every(prefix => /^[0-9]{2}$/.test(prefix)), country.iso2).toBe(true);
      } else {
        expect(prefixes, country.iso2).toEqual([]);
      }
    }
  });

  it("does not invent mobile-only prefixes for NANP countries", () => {
    for (const country of SIGNUP_PHONE_COUNTRIES.filter(item => item.dialCode === "1")) {
      expect(getSignupPhonePrefixes(country.iso2), country.iso2).toEqual([]);
    }
  });

  it("accepts every configured Madagascar mobile prefix with seven remaining digits", () => {
    for (const displayPrefix of MADAGASCAR_PHONE_PREFIXES) {
      const prefix = displayPrefix.slice(1);
      expect(normalizeSignupPhone("MG", prefix, "1234567")?.e164)
        .toBe("+261" + prefix + "1234567");
    }
  });

  it("validates mobile numbers after the selected prefix for different countries", () => {
    expect(normalizeSignupPhone("FR", "61", "2345678")?.e164).toBe("+33612345678");
    expect(normalizeSignupPhone("US", "", "2125551234")?.e164).toBe("+12125551234");
    // Canada shares the NANP format: enter the complete national number.
    expect(normalizeSignupPhone("CA", "", "4166234567")?.country).toBe("CA");
    expect(normalizeSignupPhone("DE", "17", "12345678")?.e164).toBe("+491712345678");
  });

  it("supports countries whose valid national mobile number has fewer than four digits after the prefix", () => {
    expect(normalizeSignupPhone("NU", "56", "12")?.e164).toBe("+6835612");
    expect(normalizeSignupPhone("AC", "20", "123")?.e164).toBe("+24720123");
    expect(getSignupPhonePrefixes("NU")).toContain("56");
    expect(getSignupPhonePrefixes("AC")).toContain("20");
  });

  it("keeps country selection explicit when calling codes are shared", () => {
    const us = normalizeSignupPhone("US", "", "2125551234");
    expect(us?.country).toBe("US");
    expect(us?.e164).toBe("+12125551234");
  });

  it("rejects short, long, nonnumeric, unsupported and country-mismatched numbers", () => {
    expect(normalizeSignupPhone("MG", "32", "123456")).toBeNull();
    expect(normalizeSignupPhone("MG", "32", "12345678")).toBeNull();
    expect(normalizeSignupPhone("MG", "32", "1234abc")).toBeNull();
    expect(normalizeSignupPhone("MG", "31", "1234567")).toBeNull();
    expect(normalizeSignupPhone("MG", "032", "1234567")).toBeNull();
    expect(normalizeSignupPhone("FR", "032", "612345678")).toBeNull();
    expect(normalizeSignupPhone("FR", "61", "234567")).toBeNull();
    expect(normalizeSignupPhone("US", "", "12345")).toBeNull();
    expect(normalizeSignupPhone("US", "21", "25551234")).toBeNull();
    expect(normalizeSignupPhone("XX", "12", "123456789")).toBeNull();
    expect(normalizeSignupPhone("TA", "", "1234567")).toBeNull();
    expect(getSignupPhonePrefixes("TA")).toEqual([]);
  });
});
