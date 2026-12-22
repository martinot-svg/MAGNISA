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
  const numericAmount = amount === null || amount === undefined ? NaN : Number(amount);
  if (!Number.isFinite(numericAmount)) return <span className={className}>—</span>;
  const sourceCode = sourceCurrency ?? "MGA";
  const isSupportedSource = sourceCode === "EUR" || sourceCode === "USD" || sourceCode === "MGA";
  const source = isSupportedSource ? sourceCode : null;
  const formatOriginal = () => {
    try {
      return new Intl.NumberFormat("fr-FR", {
        style: "currency",
        currency: sourceCode,
        minimumFractionDigits: sourceCode === "MGA" ? 0 : 2,
        maximumFractionDigits: sourceCode === "MGA" ? 0 : 2,
      }).format(numericAmount);
    } catch {
      return `${numericAmount.toLocaleString("fr-FR")} ${sourceCode}`;
    }
  };
  if (!context || !source || source === context.currency) {
    return <span className={className}>{formatOriginal()}</span>;
  }
  const converted = convertDisplayAmount(numericAmount, source, context.currency, context.rates);
  if (converted === null) {
    return <span className={className} title="Taux BFM indisponible — montant présenté dans sa devise d’origine">
      {formatOriginal()}
    </span>;
  }
  return <span className={className} title={`Valeur convertie à titre d’affichage depuis ${source}`}>
    {formatDisplayAmount(converted, context.currency)}
  </span>;
}
