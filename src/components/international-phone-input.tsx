"use client";

import { useMemo, useState } from "react";
import { SIGNUP_PHONE_COUNTRIES, getSignupPhoneDialCode } from "@/lib/auth/phone";
import { useResidenceCountry } from "@/components/residence-country-context";

type Props = {
  name: string;
  defaultValue?: string | null;
  defaultCountry?: string;
  label?: string;
  required?: boolean;
  id?: string;
  disabled?: boolean;
  onValueChange?: (value: string) => void;
  countryCode?: string;
  onCountryChange?: (country: string) => void;
};

/** Shared international phone field; values are submitted in E.164 format. */
export function InternationalPhoneInput({
  name,
  defaultValue = "",
  defaultCountry = "MG",
  label = "Téléphone",
  required = false,
  id = "international-phone",
  disabled = false,
  onValueChange,
  countryCode: controlledCountryCode,
  onCountryChange,
}: Props) {
  const residenceCountry = useResidenceCountry();
  const countries = useMemo(
    () => [...SIGNUP_PHONE_COUNTRIES].sort((a, b) => a.iso2.localeCompare(b.iso2)),
    [],
  );
  const names = useMemo(() => new Intl.DisplayNames(["fr"], { type: "region" }), []);
  const initial = useMemo(() => {
    const raw = String(defaultValue || "").trim();
    const digits = raw.replace(/\D/g, "");
    if (!digits) return { country: defaultCountry, national: "" };
    const matches = countries
      .filter((country) => digits.startsWith(country.dialCode))
      .sort((a, b) => b.dialCode.length - a.dialCode.length);
    const match = matches.find((country) => country.iso2 === defaultCountry) || matches[0];
    if (raw.startsWith("+") && match) {
      return { country: match.iso2, national: digits.slice(match.dialCode.length) };
    }
    const fallback = countries.find((country) => country.iso2 === defaultCountry);
    return {
      country: defaultCountry,
      national: fallback?.iso2 === "MG" && digits.startsWith("0") ? digits.slice(1) : digits,
    };
  }, [defaultValue, defaultCountry, countries]);

  const [localCountryCode, setLocalCountryCode] = useState(initial.country);
  const countryCode = controlledCountryCode ?? residenceCountry?.country ?? localCountryCode;
  const updateCountry = (nextCountry: string) => {
    if (controlledCountryCode !== undefined) onCountryChange?.(nextCountry);
    else if (residenceCountry) residenceCountry.setCountry(nextCountry);
    else setLocalCountryCode(nextCountry);
  };
  const [nationalNumber, setNationalNumber] = useState(initial.national);
  const selected = countries.find((country) => country.iso2 === countryCode);
  const isResidenceSynced = controlledCountryCode !== undefined || residenceCountry !== null;
  const maxNationalLength = selected ? Math.max(0, 15 - selected.dialCode.length) : 14;
  const normalizedNational = nationalNumber.replace(/\D/g, "").slice(0, maxNationalLength);
  const e164 = normalizedNational && selected ? `+${selected.dialCode}${normalizedNational}` : "";

  return (
    <div className="field">
      <label htmlFor={id}>{label}{required ? " *" : ""}</label>
      <div className="grid2">
        <div className="field">
          <label>{isResidenceSynced ? "Indicatif international" : "Pays / indicatif"}</label>
          {isResidenceSynced ? (
            <output aria-live="polite" aria-label="Indicatif international">+{getSignupPhoneDialCode(countryCode)}</output>
          ) : (
            <select
              id={`${id}-country`}
              value={countryCode}
              onChange={(event) => {
                const nextCountry = event.target.value;
                const next = countries.find((item) => item.iso2 === nextCountry);
                const nextMax = next ? Math.max(0, 15 - next.dialCode.length) : 14;
                const nextNational = normalizedNational.slice(0, nextMax);
                updateCountry(nextCountry);
                setNationalNumber(nextNational);
                onValueChange?.(nextNational && next ? `+${next.dialCode}${nextNational}` : "");
              }}
              aria-label="Pays et indicatif téléphonique"
              disabled={disabled}
            >
              {countries.map((country) => (
                <option key={country.iso2} value={country.iso2}>
                  {names.of(country.iso2) || country.iso2} (+{country.dialCode})
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="field">
          <label htmlFor={id}>Numéro national</label>
          <input
            id={id}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            value={normalizedNational}
            onChange={(event) => {
              const nextNational = event.target.value.replace(/\D/g, "").slice(0, maxNationalLength);
              setNationalNumber(nextNational);
              onValueChange?.(nextNational && selected ? `+${selected.dialCode}${nextNational}` : "");
            }}
            placeholder="Numéro sans indicatif"
            maxLength={maxNationalLength}
            required={required}
            disabled={disabled}
          />
        </div>
      </div>
      <input type="hidden" name={name} value={e164} disabled={disabled} />
      <small className="muted">Format international E.164. La validation du numéro dépend du pays et de son usage.</small>
    </div>
  );
}
