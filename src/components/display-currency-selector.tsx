"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setDisplayCurrencyAction } from "@/server/actions/currency-display";
import {
  buildCurrencyRateMap,
  getCurrencyRateFreshness,
  type DisplayCurrency,
  type OfficialCurrencyRate,
} from "@/lib/currency-display";

const OPTIONS: Array<{ value: DisplayCurrency; label: string }> = [
  { value: "MGA", label: "MGA" },
  { value: "EUR", label: "EUR" },
  { value: "USD", label: "USD" },
];

export function DisplayCurrencySelector({
  initialCurrency,
  rates,
  today,
  onCurrencyChange,
}: {
  initialCurrency: DisplayCurrency;
  rates: OfficialCurrencyRate[];
  today: string;
  onCurrencyChange?: (currency: DisplayCurrency) => void;
}) {
  const [currency, setCurrency] = useState(initialCurrency);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const rateMap = buildCurrencyRateMap(rates);
  const latestDateFor = (code: "EUR" | "USD") =>
    rates.filter((rate) => rate.base_currency === code).map((rate) => rate.rate_date).sort().at(-1) ?? null;
  const euroDate = latestDateFor("EUR");
  const dollarDate = latestDateFor("USD");
  const latestRateDate = currency === "MGA"
    ? [euroDate, dollarDate].filter((date): date is string => Boolean(date)).sort().at(-1) ?? null
    : [euroDate, dollarDate].filter((date): date is string => Boolean(date)).sort()[0] ?? null;
  const freshness = getCurrencyRateFreshness(latestRateDate, today, 3);
  const hasRequiredRates = currency === "MGA" || Boolean(rateMap.EUR && rateMap.USD);

  function changeCurrency(next: DisplayCurrency) {
    if (next === currency || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        await setDisplayCurrencyAction(next);
        setCurrency(next);
        onCurrencyChange?.(next);
        router.refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer la devise.");
      }
    });
  }

  return (
    <div className="mg-currency-control" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <label className="sr-only" htmlFor="mg-display-currency">Devise d’affichage</label>
      <select
        id="mg-display-currency"
        aria-label="Devise d’affichage"
        value={currency}
        disabled={pending}
        style={{ minHeight: 34, maxWidth: 170, border: "1px solid var(--border, #d5dbe7)", borderRadius: 9, padding: "5px 9px", background: "var(--surface, #fff)", color: "inherit", font: "inherit", fontSize: 12 }}
        onChange={(event) => changeCurrency(event.target.value as DisplayCurrency)}
      >
        {OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <span className="mg-currency-status mg-currency-mobile-sr" style={{ fontSize: 11, color: freshness === "stale" || freshness === "unknown" ? "#b45309" : "var(--muted, #64748b)" }} role="status" aria-live="polite">
        {pending ? "Enregistrement…" :
          freshness === "stale" ? "Taux BFM ancien" :
          freshness === "unknown" ? "Taux BFM indisponible" :
          latestRateDate ? `BFM · ${latestRateDate}` : "Taux BFM indisponible"}
      </span>
      {currency !== "MGA" && !hasRequiredRates ? (
        <span className="mg-currency-warning mg-currency-mobile-sr" style={{ fontSize: 11, color: "#b45309" }} role="status">Conversion indisponible : taux EUR/USD manquant.</span>
      ) : null}
      {error ? <span className="mg-currency-error" style={{ fontSize: 11, color: "#b91c1c" }} role="alert">{error}</span> : null}
    </div>
  );
}
