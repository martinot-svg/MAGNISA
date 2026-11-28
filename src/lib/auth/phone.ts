import metadata from "@/data/international-phone-metadata.json";

/**
 * Country calling codes and mobile-number validation patterns are generated
 * from Google's libphonenumber PhoneNumberMetadata.xml (Apache-2.0).
 * Source snapshot: 2026-11-18. Keep this file synchronized with that source.
 */
export type SignupPhoneCountry = {
  iso2: string;
  dialCode: string;
  mobilePattern: string | null;
  mobileLengths: number[];
};

export const SIGNUP_PHONE_COUNTRIES = metadata as unknown as readonly SignupPhoneCountry[];
/** Legacy national display prefixes for Madagascar, including its domestic trunk zero. */
export const MADAGASCAR_PHONE_PREFIXES = ["032","033","034","035","036","037","038","039"] as const;

type PrefixNode =
  | { type: "chars"; chars: string[] }
  | { type: "sequence"; nodes: PrefixNode[] }
  | { type: "alternation"; nodes: PrefixNode[] }
  | { type: "repeat"; node: PrefixNode; min: number; max: number };

/**
 * Read the first two digits accepted by a libphonenumber mobile-number regex.
 * This is a small parser for the regular-expression subset used by the
 * upstream metadata; unsupported syntax fails closed instead of guessing.
 */
function extractMobilePrefixes(pattern: string, width = 2): string[] {
  let index = 0;

  function parseAlternation(): PrefixNode {
    const nodes = [parseSequence()];
    while (pattern[index] === "|") {
      index += 1;
      nodes.push(parseSequence());
    }
    return nodes.length === 1 ? nodes[0] : { type: "alternation", nodes };
  }

  function parseSequence(): PrefixNode {
    const nodes: PrefixNode[] = [];
    while (index < pattern.length && pattern[index] !== ")" && pattern[index] !== "|") {
      let node = parseAtom();
      const quantifier = pattern[index];
      if (quantifier === "?" || quantifier === "*" || quantifier === "+") {
        index += 1;
        node = {
          type: "repeat",
          node,
          min: quantifier === "+" ? 1 : 0,
          max: quantifier === "?" ? 1 : width + 1,
        };
      } else if (quantifier === "{") {
        index += 1;
        let minText = "";
        while (/\d/.test(pattern[index] || "")) minText += pattern[index++];
        if (!minText) throw new Error("Invalid quantifier");
        const min = Number(minText);
        let max = min;
        if (pattern[index] === ",") {
          index += 1;
          let maxText = "";
          while (/\d/.test(pattern[index] || "")) maxText += pattern[index++];
          max = maxText ? Number(maxText) : width + 1;
        }
        if (pattern[index] !== "}") throw new Error("Unclosed quantifier");
        index += 1;
        node = { type: "repeat", node, min, max };
      }
      nodes.push(node);
    }
    return nodes.length === 1 ? nodes[0] : { type: "sequence", nodes };
  }

  function parseAtom(): PrefixNode {
    const char = pattern[index++];
    if (char === "(") {
      if (pattern.slice(index, index + 2) === "?:") index += 2;
      const node = parseAlternation();
      if (pattern[index] !== ")") throw new Error("Unclosed group");
      index += 1;
      return node;
    }
    if (char === "[") {
      if (pattern[index] === "^") throw new Error("Negated character class is unsupported");
      const chars: string[] = [];
      while (index < pattern.length && pattern[index] !== "]") {
        const start = pattern[index++];
        if (start === "\\") {
          const escaped = pattern[index++];
          if (escaped !== "d") throw new Error("Unsupported character-class escape");
          chars.push(..."0123456789");
        } else if (pattern[index] === "-" && pattern[index + 1] !== "]") {
          index += 1;
          const end = pattern[index++];
          if (!/[0-9]/.test(start) || !/[0-9]/.test(end)) throw new Error("Unsupported character range");
          for (let digit = Number(start); digit <= Number(end); digit += 1) chars.push(String(digit));
        } else {
          chars.push(start);
        }
      }
      if (pattern[index] !== "]") throw new Error("Unclosed character class");
      index += 1;
      return { type: "chars", chars: [...new Set(chars)] };
    }
    if (char === "\\") {
      const escaped = pattern[index++];
      if (escaped === "d") return { type: "chars", chars: [..."0123456789"] };
      throw new Error("Unsupported escape");
    }
    if (/[0-9]/.test(char || "")) return { type: "chars", chars: [char] };
    throw new Error("Unsupported regular-expression atom");
  }

  const ast = parseAlternation();
  if (index !== pattern.length) throw new Error("Unexpected trailing expression");

  const unique = (values: string[]) => [...new Set(values)];
  const combine = (left: string[], right: string[]) => unique(
    left.flatMap(a => right.map(b => (a + b).slice(0, width))),
  );

  function evaluate(node: PrefixNode): string[] {
    if (node.type === "chars") return node.chars;
    if (node.type === "alternation") return unique(node.nodes.flatMap(evaluate));
    if (node.type === "sequence") return node.nodes.reduce(
      (result, child) => combine(result, evaluate(child)),
      [""],
    );
    const maximum = Math.max(node.min, Math.min(node.max, width + 1));
    let current = [""];
    const results: string[] = [];
    for (let count = 0; count <= maximum; count += 1) {
      if (count >= node.min) results.push(...current);
      if (count < maximum) current = combine(current, evaluate(node.node));
    }
    return unique(results);
  }

  return evaluate(ast).filter(prefix => prefix.length === width && /^[0-9]+$/.test(prefix)).sort();
}

function getMetadataMobilePrefixes(country: SignupPhoneCountry): readonly string[] {
  // The North American Numbering Plan (+1) does not reserve separate
  // national prefixes for mobile versus fixed-line numbers.
  if (!country.mobilePattern || country.dialCode === "1") return [];
  try {
    return extractMobilePrefixes(country.mobilePattern);
  } catch {
    // Keep signup available if a future upstream regex adds unsupported syntax.
    // The metadata-coverage test will flag the missing prefix list for correction.
    return [];
  }
}

const MOBILE_PREFIXES_BY_COUNTRY = new Map<string, readonly string[]>(
  SIGNUP_PHONE_COUNTRIES.map(country => [
    country.iso2,
    getMetadataMobilePrefixes(country),
  ] as const),
);

/** Two-digit national-significant-number prefixes derived from the mobile metadata. */
export function getSignupPhonePrefixes(countryIso2: string): readonly string[] {
  return MOBILE_PREFIXES_BY_COUNTRY.get(countryIso2) ?? [];
}

export function getSignupPhoneCountry(countryIso2: string): SignupPhoneCountry | undefined {
  return SIGNUP_PHONE_COUNTRIES.find(item => item.iso2 === countryIso2);
}

export function getSignupPhoneDialCode(countryIso2: string): string {
  return getSignupPhoneCountry(countryIso2)?.dialCode ?? "";
}

/** Validate the selected national mobile prefix and number against the selected ISO country. */
export function normalizeSignupPhone(
  countryIso2: string,
  prefix: string,
  national: string,
): { country: string; e164: string } | null {
  const country = getSignupPhoneCountry(countryIso2);
  if (!country?.mobilePattern || !/^[0-9]+$/.test(national)) return null;

  const prefixes = getSignupPhonePrefixes(countryIso2);
  let nationalSignificantNumber: string;
  if (prefixes.length > 0) {
    if (!prefixes.includes(prefix)) return null;
    nationalSignificantNumber = prefix + national;
  } else {
    // NANP countries have no mobile-only prefix: accept the complete NSN.
    if (country.dialCode !== "1" || prefix !== "") return null;
    nationalSignificantNumber = national;
  }
  if (!country.mobileLengths.includes(nationalSignificantNumber.length)) return null;
  if (!new RegExp(`^(?:${country.mobilePattern})$`).test(nationalSignificantNumber)) return null;

  const e164Digits = country.dialCode + nationalSignificantNumber;
  if (e164Digits.length > 15) return null;
  return { country: countryIso2, e164: `+${e164Digits}` };
}
