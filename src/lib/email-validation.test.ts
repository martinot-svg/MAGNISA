import { describe, expect, it } from "vitest";
import { isValidEmailAddress } from "./email-validation";

describe("isValidEmailAddress", () => {
  it("accepts standard and subdomain email addresses", () => {
    expect(isValidEmailAddress("person@example.com")).toBe(true);
    expect(isValidEmailAddress("person.name+tag@mail.example.org")).toBe(true);
  });

  it("rejects whitespace, missing parts and malformed domains", () => {
    for (const value of ["", "person @example.com", "person@example", "@example.com", "person@", "person\\n@example.com"]) {
      expect(isValidEmailAddress(value)).toBe(false);
    }
  });
});
