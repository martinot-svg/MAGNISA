export type CommercialAmountDisplayMode = "ht" | "ttc" | "both" | "none";

export type CommercialDocumentTotalsInput = {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  mode: CommercialAmountDisplayMode;
};

export function calculateCommercialDocumentTotals(input: CommercialDocumentTotalsInput) {
  const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  const subtotalHt = round(input.subtotal);
  const discountTotal = round(input.discountTotal);
  const netHt = round(subtotalHt - discountTotal);
  const taxTotal = round(input.taxTotal);
  const totalTtc = round(input.total);
  return {
    subtotalHt,
    discountTotal,
    netHt,
    taxTotal,
    totalTtc,
    showAmounts: input.mode !== "none",
    amountInWords: input.mode === "ht" ? netHt : totalTtc,
  };
}
