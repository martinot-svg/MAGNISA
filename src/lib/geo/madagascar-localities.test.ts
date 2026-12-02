import entries from "@/data/madagascar-localities.json";
import supplementalEntries from "@/data/madagascar-communes-supplement.json";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";
import { describe, expect, it } from "vitest";
import { resolveLocality, suggestMadagascarLocalities } from "./madagascar-localities";

describe("Madagascar national locality suggestions", () => {
  it("contains all 24 registration regions and the complete 1,579-row supplementary commune catalogue", () => {
    const supplemental = supplementalEntries as [string, string, string][];
    const legacy = entries as [string, string, string, string][];
    const validRegionCodes = new Set(REGISTRATION_REGIONS.map(region => region.code));
    expect(REGISTRATION_REGIONS).toHaveLength(24);
    expect(supplemental).toHaveLength(1579);
    expect(new Set(supplemental.map(row => row[1])).size).toBe(119);
    expect(supplemental.every(row => row.every(value => typeof value === "string" && value.trim().length > 0))).toBe(true);
    expect(supplemental.every(row => validRegionCodes.has(row[2]))).toBe(true);
    expect(new Set(supplemental.map(row => JSON.stringify(row))).size).toBe(supplemental.length);
    expect(legacy.every(row => validRegionCodes.has(row[3]))).toBe(true);
    expect(new Set(supplemental.map(row => row[2])).size).toBe(24);
  });

  it("returns the complete catalogue for every one of the 24 regions", () => {
    const legacy = entries as [string, string, string, string][];
    const supplemental = supplementalEntries as [string, string, string][];
    for (const region of REGISTRATION_REGIONS) {
      const regionalLegacy = legacy.filter(row => row[3] === region.code);
      const regionalSupplemental = supplemental.filter(row => row[2] === region.code);
      const normalize = (value: string) => value.normalize("NFD")
        .replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[-']/g, " ")
        .replace(/\\s+/g, " ").trim();
      const knownCommunes = new Set(regionalLegacy.map(row => normalize(row[1] + "|" + row[2])));
      const additionalCommunes = regionalSupplemental.filter(row =>
        !knownCommunes.has(normalize(row[0] + "|" + row[1]))
      ).length;
      const expected = regionalLegacy.length + knownCommunes.size + additionalCommunes;
      const actual = suggestMadagascarLocalities(region.code, "", 5000);
      expect(actual).toHaveLength(expected);
      expect(actual.every(item => resolveLocality(item.ref, region.code)?.name === item.name)).toBe(true);
    }
  });

  it("finds Ambahikily in Morombe without redirecting to Toliara", () => {
    const options = suggestMadagascarLocalities("908","Ambahikily",20);
    const result = options.find(x => x.name === "Ambahikily" && x.district === "Morombe");
    expect(result).toBeDefined();
    expect(result?.commune).toBe("Ambahikily");
    expect(result?.ref && resolveLocality(result.ref,"908")).toEqual(result);
  });
  it("finds Ambalavao in Haute Matsiatra and keeps the district context", () => {
    const options = suggestMadagascarLocalities("916","Ambalavao");
    expect(options.some(x => x.name === "Ambalavao" && x.district === "Ambalavao")).toBe(true);
  });
  it("prevents a locality reference from crossing registration regions", () => {
    const option = suggestMadagascarLocalities("908","Ambahikily")[0];
    expect(option).toBeDefined();
    expect(resolveLocality(option.ref,"916")).toBeNull();
    expect(resolveLocality("f:9999999","908")).toBeNull();
    expect(suggestMadagascarLocalities("000","Ambahikily")).toEqual([]);
  });
  it("exposes every commune and fokontany immediately without requiring a search", () => {
    const options = suggestMadagascarLocalities("908", "", 5000);
    const legacy = entries as [string, string, string, string][];
    const supplemental = supplementalEntries as [string, string, string][];
    const regionalLegacy = legacy.filter(row => row[3] === "908");
    const knownCommunes = new Set(regionalLegacy.map(row => row[1] + "|" + row[2]));
    const additionalCommunes = supplemental.filter(row => row[2] === "908" && !knownCommunes.has(row[0] + "|" + row[1])).length;
    expect(options.length).toBe(regionalLegacy.length + knownCommunes.size + additionalCommunes);
    expect(options.some(item => item.type === "fokontany")).toBe(true);
    expect(options.some(item => item.type === "commune")).toBe(true);
    expect(options.every(item => resolveLocality(item.ref, "908")?.name === item.name)).toBe(true);
    expect(suggestMadagascarLocalities("916", "", 5000).every(item => item.district !== "Atsimo-Andrefana")).toBe(true);
  });
  it("sorts the complete initial locality catalogue deterministically", () => {
    const options = suggestMadagascarLocalities("908", "", 5000);
    const sorted = [...options].sort((a, b) => a.name.localeCompare(b.name, "fr") || a.district.localeCompare(b.district, "fr"));
    expect(options).toEqual(sorted);
  });
  it("handles accents, one-character searches and complete regional browsing", () => {
    const initial = suggestMadagascarLocalities("908", "", 5000);
    expect(initial.length).toBeGreaterThan(1000);
    expect(initial.length).toBeLessThan(5000);
    expect(initial.some(x => x.type === "fokontany")).toBe(true);
    const oneCharacterMatches = suggestMadagascarLocalities("908", "a", 20);
    expect(oneCharacterMatches.length).toBeGreaterThan(0);
    expect(oneCharacterMatches.every(x => x.type === "commune" || x.type === "fokontany")).toBe(true);
    expect(suggestMadagascarLocalities("916", "Ambalaváo").length).toBeGreaterThan(0);
    expect(suggestMadagascarLocalities("908", "Ambahikily").some(x => x.district === "Morombe")).toBe(true);
  });
});
