"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type ResidenceCountryContextValue = {
  country: string;
  setCountry: (country: string) => void;
};

const ResidenceCountryContext = createContext<ResidenceCountryContextValue | null>(null);

export function ResidenceCountryProvider({
  initialCountry = "MG",
  onCountryChange,
  children,
}: {
  initialCountry?: string;
  onCountryChange?: (country: string) => void;
  children: ReactNode;
}) {
  const [country, setCountryState] = useState(initialCountry);
  const setCountry = useCallback((nextCountry: string) => {
    setCountryState(nextCountry);
    onCountryChange?.(nextCountry);
  }, [onCountryChange]);

  return (
    <ResidenceCountryContext.Provider value={{ country, setCountry }}>
      {children}
    </ResidenceCountryContext.Provider>
  );
}

export function useResidenceCountry() {
  return useContext(ResidenceCountryContext);
}
