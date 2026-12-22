export type DisplayCurrency = "MGA" | "EUR" | "USD";

export type OfficialCurrencyRate = {
  base_currency: "EUR" | "USD";
  quote_currency: "MGA";
  rate: number | string;
  rate_date: string;
  checked_at: string;
  source_code: "BFM_MID" | "DOUANES_WEEKLY";
  source_label: string;
  source_url: string;
};

export type CurrencyRateMap = Partial<Record<"EUR" | "USD", number>>;

export function buildCurrencyRateMap(
  rates: OfficialCurrencyRate[],
  preferredSource: OfficialCurrencyRate["source_code"] = "BFM_MID",
): CurrencyRateMap {
  const result: CurrencyRateMap = {};
  for (const currency of ["EUR", "USD"] as const) {
    const candidates = rates
      .filter((rate) => rate.base_currency === currency && rate.quote_currency === "MGA")
      .sort((a, b) => {
        const sourceA = a.source_code === preferredSource ? 1 : 0;
        const sourceB = b.source_code === preferredSource ? 1 : 0;
        return sourceB - sourceA || b.rate_date.localeCompare(a.rate_date) ||
          b.checked_at.localeCompare(a.checked_at);
      });
    const rate = candidates[0] ? Number(candidates[0].rate) : NaN;
    if (Number.isFinite(rate) && rate > 0) result[currency] = rate;
  }
  return result;
}

/** Converts only a presentation value. Never use this for persisted accounting values. */
export function convertDisplayAmount(
  amount: number,
  sourceCurrency: DisplayCurrency,
  displayCurrency: DisplayCurrency,
  rates: CurrencyRateMap,
): number | null {
  if (!Number.isFinite(amount)) return null;
  if (sourceCurrency === displayCurrency) return amount;

  const sourceToMGA = sourceCurrency === "MGA" ? 1 : rates[sourceCurrency];
  const displayToMGA = displayCurrency === "MGA" ? 1 : rates[displayCurrency];
  if (!sourceToMGA || !displayToMGA) return null;

  const converted = amount * sourceToMGA / displayToMGA;
  return Number.isFinite(converted) ? converted : null;
}

export function formatDisplayAmount(
  amount: number,
  currency: DisplayCurrency,
  locale = "fr-FR",
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: currency === "MGA" ? 0 : 2,
    maximumFractionDigits: currency === "MGA" ? 0 : 2,
  }).format(amount);
}
