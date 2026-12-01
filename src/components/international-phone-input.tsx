"use client";

import { useMemo, useState } from "react";
import { SIGNUP_PHONE_COUNTRIES } from "@/lib/auth/phone";

type Props = {
  name: string;
  defaultValue?: string | null;
  defaultCountry?: string;
  label?: string;
  required?: boolean;
  id?: string;
  disabled?: boolean;
  onValueChange?: (value: string) => void;
};

/**
 * Shared international phone field.
 * Stores one E.164 value while keeping the calling code separate in the UI.
 * It intentionally does not infer whether a number is mobile or landline.
 */
export function InternationalPhoneInput({
  name,
  defaultValue = "",
  defaultCountry = "MG",
  label = "Téléphone",
  required = false,
  id = "international-phone",
  disabled = false,
  onValueChange,
}: Props) {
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
    const national = fallback?.iso2 === "MG" && digits.startsWith("0") ? digits.slice(1) : digits;
    return { country: defaultCountry, national };
  }, [defaultValue, defaultCountry, countries]);

  const [countryCode, setCountryCode] = useState(initial.country);
  const [nationalNumber, setNationalNumber] = useState(initial.national);
  const selected = countries.find((country) => country.iso2 === countryCode);
  const normalizedNational = nationalNumber.replace(/\D/g, "").slice(0, 14);
  const e164 = normalizedNational && selected
    ? `+${selected.dialCode}${normalizedNational}`.slice(0, 16)
    : "";

  return (
    <div className="field">
      <label htmlFor={id}>{label}{required ? " *" : ""}</label>
      <div className="grid2">
        <div className="field">
          <label htmlFor={`${id}-country`}>Pays / indicatif</label>
          <select
            id={`${id}-country`}
            value={countryCode}
            onChange={(event) => {
              const nextCountry = event.target.value;
              const next = countries.find((item) => item.iso2 === nextCountry);
              setCountryCode(nextCountry);
              onValueChange?.(normalizedNational && next ? `+${next.dialCode}${normalizedNational}` : "");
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
              const nextNational = event.target.value.replace(/\D/g, "").slice(0, 14);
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
      <small className="muted">Enregistrement au format international E.164. La validation du numéro dépendra du pays et du contexte d’utilisation.</small>
    </div>
  );
}
