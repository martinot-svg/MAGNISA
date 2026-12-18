import { describe, expect, it } from "vitest";
import { amountInWords } from "./amount-in-words";

describe("Montants monétaires en lettres", () => {
  it("écrit un montant MGA en toutes lettres avec ariary", () => {
    expect(amountInWords(1_250_000, "MGA")).toBe(
      "un million deux cent cinquante mille ariary",
    );
  });

  it("conserve l'unité ariary au singulier comme au pluriel", () => {
    expect(amountInWords(1, "MGA")).toBe("un ariary");
    expect(amountInWords(2, "MGA")).toBe("deux ariary");
  });

  it("exprime les décimales sans perdre l'unité monétaire", () => {
    expect(amountInWords(1.25, "MGA")).toBe(
      "un ariary et vingt-cinq centièmes d'ariary",
    );
  });

  it("gère les montants négatifs sans produire de fraction négative", () => {
    expect(amountInWords(-1.25, "MGA")).toBe(
      "moins un ariary et vingt-cinq centièmes d'ariary",
    );
  });

  it("accorde les unités monétaires connues", () => {
    expect(amountInWords(1, "EUR")).toBe("un euro");
    expect(amountInWords(2, "EUR")).toBe("deux euros");
  });

  it("refuse les valeurs non finies et les montants hors précision sûre", () => {
    expect(() => amountInWords(Number.NaN, "MGA")).toThrow("Montant invalide");
    expect(() => amountInWords(Number.MAX_SAFE_INTEGER * 2, "MGA")).toThrow(
      "Montant hors limites",
    );
  });
});
