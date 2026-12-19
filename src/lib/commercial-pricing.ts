export type PriceEntryMode = "ht" | "ttc";

export type CommercialLineCalculation = {
  unitPriceHt: number;
  gross: number;
  discount: number;
  ht: number;
  tax: number;
  ttc: number;
};

export function roundCommercialAmount(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Converts a catalogue HT price into the company's configured input representation. */
export function unitPriceFromHt(unitPriceHt: number, taxRate: number, mode: PriceEntryMode): number {
  if (!Number.isFinite(unitPriceHt) || unitPriceHt < 0) throw new Error("Prix unitaire invalide.");
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error("Taux de taxe invalide.");
  return roundCommercialAmount(mode === "ttc" ? unitPriceHt * (1 + taxRate / 100) : unitPriceHt);
}

/** Preview-only mirror of the database rule. The database RPC remains authoritative. */
export function calculateCommercialLine(input: {
  quantity: number;
  unitPrice: number;
  discountPct: number;
  taxRate: number;
  priceEntryMode: PriceEntryMode;
}): CommercialLineCalculation {
  const { quantity, unitPrice, discountPct, taxRate, priceEntryMode } = input;
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Quantité invalide.");
  if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 100) throw new Error("Remise invalide.");
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error("Taux de taxe invalide.");
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error("Prix unitaire invalide.");

  const unitPriceHt = roundCommercialAmount(
    priceEntryMode === "ttc" ? unitPrice / (1 + taxRate / 100) : unitPrice,
  );
  const gross = roundCommercialAmount(quantity * unitPriceHt);
  const discount = roundCommercialAmount(gross * discountPct / 100);
  const ht = roundCommercialAmount(gross - discount);
  const tax = roundCommercialAmount(ht * taxRate / 100);
  return { unitPriceHt, gross, discount, ht, tax, ttc: roundCommercialAmount(ht + tax) };
}
