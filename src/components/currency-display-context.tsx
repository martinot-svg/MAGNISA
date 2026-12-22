"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  convertDisplayAmount,
  formatDisplayAmount,
  type CurrencyRateMap,
  type DisplayCurrency,
  type OfficialCurrencyRate,
  buildCurrencyRateMap,
} from "@/lib/currency-display";

type CurrencyDisplayContextValue = {
  currency: DisplayCurrency;
  rates: CurrencyRateMap;
};

const CurrencyDisplayContext = createContext<CurrencyDisplayContextValue | null>(null);

export function CurrencyDisplayProvider({
  currency,
  rates,
  children,
}: {
  currency: DisplayCurrency;
  rates: OfficialCurrencyRate[];
  children: ReactNode;
}) {
  return (
    <CurrencyDisplayContext.Provider value={{ currency, rates: buildCurrencyRateMap(rates) }}>
      {children}
    </CurrencyDisplayContext.Provider>
  );
}

export function useCurrencyDisplay() {
  return useContext(CurrencyDisplayContext);
}

export function DisplayAmount({
  amount,
  sourceCurrency = "MGA",
  className,
}: {
  amount: number | string | null | undefined;
  sourceCurrency?: string | null;
  className?: string;
}) {
  const context = useContext(CurrencyDisplayContext);
  const numericAmount = Number(amount ?? 0);
  const source = sourceCurrency === "EUR" || sourceCurrency === "USD" || sourceCurrency === "MGA"
    ? sourceCurrency
    : "MGA";
  if (!context || source === context.currency) {
    return <span className={className}>{formatDisplayAmount(numericAmount, source)}</span>;
  }
  const converted = convertDisplayAmount(numericAmount, source, context.currency, context.rates);
  if (converted === null) {
    return <span className={className} title="Taux BFM indisponible — montant présenté dans sa devise d’origine">
      {formatDisplayAmount(numericAmount, source)}
    </span>;
  }
  return <span className={className} title={`Valeur convertie à titre d’affichage depuis ${source}`}>
    {formatDisplayAmount(converted, context.currency)}
  </span>;
}
