import { describe, expect, it } from "vitest";
import { resolveLocality, suggestMadagascarLocalities } from "./madagascar-localities";

describe("Madagascar national locality suggestions", () => {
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
  it("shows communes immediately for a selected region without a search query", () => {
    const options = suggestMadagascarLocalities("908", "", 20);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every(item => item.type === "commune")).toBe(true);
    expect(options.every(item => item.ref.startsWith("c:"))).toBe(true);
    expect(suggestMadagascarLocalities("916", "", 20).every(item => item.district !== "Atsimo-Andrefana")).toBe(true);
  });
  it("sorts initial commune suggestions alphabetically and deterministically", () => {
    const options = suggestMadagascarLocalities("908", "", 20);
    const names = options.map(item => item.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "fr")));
  });
  it("handles accents, one-character searches and bounded initial commune browsing", () => {
    const initial = suggestMadagascarLocalities("908", "", 30);
    expect(initial.length).toBeGreaterThan(0);
    expect(initial.length).toBeLessThanOrEqual(30);
    expect(initial.every(x => x.type === "commune")).toBe(true);
    const oneCharacterMatches = suggestMadagascarLocalities("908", "a", 20);
    expect(oneCharacterMatches.length).toBeGreaterThan(0);
    expect(oneCharacterMatches.every(x => x.type === "commune" || x.type === "fokontany")).toBe(true);
    expect(suggestMadagascarLocalities("916", "Ambalaváo").length).toBeGreaterThan(0);
    expect(suggestMadagascarLocalities("908", "Ambahikily").some(x => x.district === "Morombe")).toBe(true);
  });
});