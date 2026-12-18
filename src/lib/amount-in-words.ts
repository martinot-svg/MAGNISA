const units = ["zéro","un","deux","trois","quatre","cinq","six","sept","huit","neuf","dix","onze","douze","treize","quatorze","quinze","seize"];

function under100(n: number): string {
  if (n < 17) return units[n];
  if (n < 20) return `dix-${units[n - 10]}`;
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  if (tens === 7) return unit === 1 ? "soixante et onze" : `soixante-${under100(10 + unit)}`;
  if (tens === 9) return `quatre-vingt-${under100(10 + unit)}`;
  const names: Record<number, string> = {
    2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante",
    6: "soixante", 8: "quatre-vingt",
  };
  const base = names[tens];
  if (!unit) return tens === 8 ? "quatre-vingts" : base;
  if (unit === 1 && tens !== 8) return `${base} et un`;
  return `${base}-${units[unit]}`;
}

function under1000(n: number): string {
  if (n < 100) return under100(n);
  const hundreds = Math.floor(n / 100);
  const remainder = n % 100;
  const head = hundreds === 1
    ? "cent"
    : `${units[hundreds]} cent${remainder === 0 ? "s" : ""}`;
  return remainder ? `${head} ${under100(remainder)}` : head;
}

function integerWords(value: number): string {
  const n = Math.trunc(value);
  if (n === 0) return "zéro";
  if (n < 0) return `moins ${integerWords(-n)}`;

  const scales = [
    { value: 1_000_000_000_000, singular: "billion", plural: "billions" },
    { value: 1_000_000_000, singular: "milliard", plural: "milliards" },
    { value: 1_000_000, singular: "million", plural: "millions" },
    { value: 1_000, singular: "mille", plural: "mille" },
  ];
  let remainder = n;
  const parts: string[] = [];

  for (const scale of scales) {
    const quotient = Math.floor(remainder / scale.value);
    if (!quotient) continue;
    if (scale.value === 1_000) {
      parts.push(quotient === 1 ? "mille" : `${integerWords(quotient)} mille`);
    } else {
      parts.push(`${integerWords(quotient)} ${quotient > 1 ? scale.plural : scale.singular}`);
    }
    remainder %= scale.value;
  }

  if (remainder) parts.push(under1000(remainder));
  return parts.join(" ");
}

const currencyNames: Record<string, { singular: string; plural: string }> = {
  MGA: { singular: "ariary", plural: "ariary" },
  EUR: { singular: "euro", plural: "euros" },
  USD: { singular: "dollar américain", plural: "dollars américains" },
  GBP: { singular: "livre sterling", plural: "livres sterling" },
  CHF: { singular: "franc suisse", plural: "francs suisses" },
  CAD: { singular: "dollar canadien", plural: "dollars canadiens" },
  AUD: { singular: "dollar australien", plural: "dollars australiens" },
  XOF: { singular: "franc CFA", plural: "francs CFA" },
  XAF: { singular: "franc CFA", plural: "francs CFA" },
};

function currencyUnit(currency: string, whole: number): string {
  const code = currency.trim().toUpperCase();
  const known = currencyNames[code];
  if (known) return Math.abs(whole) > 1 ? known.plural : known.singular;

  try {
    const displayName = new Intl.DisplayNames(["fr"], { type: "currency" }).of(code);
    if (displayName && displayName !== code) return displayName.toLocaleLowerCase("fr");
  } catch {
    // Preserve compatibility with runtimes that do not support currency display names.
  }
  return code;
}

function elideDe(unit: string): string {
  return /^[aeiouyhàâäéèêëîïôöùûüœ]/i.test(unit) ? `d'${unit}` : `de ${unit}`;
}

/**
 * Convert a monetary amount to French words, including the currency unit.
 * Decimal fractions are expressed as hundredths of the currency unit so the
 * wording remains mathematically exact without assuming a legal coin name.
 */
export function amountInWords(amount: number, currency = "MGA"): string {
  if (!Number.isFinite(amount)) throw new Error("Montant invalide");

  const rounded = Math.round((Math.abs(amount) + Number.EPSILON) * 100) / 100;
  const whole = Math.floor(rounded);
  if (!Number.isSafeInteger(whole)) throw new Error("Montant hors limites");
  const hundredths = Math.round((rounded - whole) * 100);
  const negative = amount < 0 && rounded > 0;
  const unit = currencyUnit(currency, whole);
  const amountWords = integerWords(whole);
  const mainWords = `${amountWords} ${unit}`;
  const fractionWords = hundredths
    ? ` et ${integerWords(hundredths)} centième${hundredths > 1 ? "s" : ""} ${elideDe(unit)}`
    : "";

  return `${negative ? "moins " : ""}${mainWords}${fractionWords}`;
}
