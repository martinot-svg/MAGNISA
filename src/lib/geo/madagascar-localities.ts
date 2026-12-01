import entries from "@/data/madagascar-localities.json";
import supplementalEntries from "@/data/madagascar-communes-supplement.json";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";

// Source: raherygino/madagascar-data (MIT, 2018), reconciled to the
// 24-region geography; this is a suggestion catalogue, not a legal registry.
// Supplement: Open Admin Data Madagascar, CC BY 4.0; 1,579 communes in 119 districts.
// Districts are mapped to MAGNISA 24-region codes; this is not a legal registry.
type LocalityRow = [name: string, commune: string, district: string, regionCode: string];
type SupplementalCommuneRow = [name: string, district: string, regionCode: string];
export type LocalitySuggestion = {
  ref: string;
  name: string;
  commune: string;
  district: string;
  type: "fokontany" | "commune" | "city";
};
const rows = entries as LocalityRow[];
const supplementalRows = supplementalEntries as SupplementalCommuneRow[];
const normalize = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[-']/g," ")
  .replace(/\s+/g," ").trim();

export function resolveLocality(ref: string, regionCode: string): LocalitySuggestion | null {
  const match = /^(f|c):(\d{1,6})$/.exec(ref);
  if (!match || !REGISTRATION_REGIONS.some(r => r.code === regionCode)) return null;
  const index = Number(match[2]);
  if (!Number.isSafeInteger(index) || index < 0 || index >= rows.length) return null;
  if (match[1] === "a") {
    if (index >= supplementalRows.length) return null;
    const [commune, district, code] = supplementalRows[index];
    if (code !== regionCode) return null;
    return { ref, name: commune, commune, district, type: "commune" };
  }
  const [place, commune, district, code] = rows[index];
  if (code !== regionCode) return null;
  const isCommune = match[1] === "c";
  return {
    ref,
    name: isCommune ? commune : place,
    commune,
    district,
    type: isCommune ? "commune" : "fokontany",
  };
}

export function suggestMadagascarLocalities(regionCode: string, query: string, limit = 12): LocalitySuggestion[] {
  if (regionCode && !REGISTRATION_REGIONS.some(r => r.code === regionCode)) return [];
  const q = normalize(query.slice(0,80));
  if (q.length > 0 && q.length < 2) return [];
  const matches: Array<{ value: LocalitySuggestion; rank: number }> = [];
  const seenCommunes = new Set<string>();
  rows.forEach(([name, commune, district, code], index) => {
    if (regionCode && code !== regionCode) return;
    const communeKey = normalize(commune + "|" + district);
    const communeName = normalize(commune);
    if (!seenCommunes.has(communeKey)) {
      seenCommunes.add(communeKey);
      if (!q || communeName.includes(q)) matches.push({
        value: { ref:`c:${index}`, name: commune, commune, district, type:"commune" },
        // Sans requête, on veut les communes listées en premier (rang 0)
        // pour que la liste s'affiche dès l'ouverture ; avec requête, on
        // garde la hiérarchie exacte / préfixe / contient.
        rank: !q ? 0 : communeName === q ? 0 : communeName.startsWith(q) ? 1 : 3,
      });
    }
    const placeName = normalize(name);
    if (q && placeName.includes(q)) matches.push({
      value: { ref:`f:${index}`, name, commune, district, type:"fokontany" },
      rank: placeName === q ? 0 : placeName.startsWith(q) ? 2 : 4,
    });
  });
  supplementalRows.forEach(([commune, district, code], index) => {
    if (code !== regionCode) return;
    const communeKey = normalize(commune + "|" + district);
    if (seenCommunes.has(communeKey)) return;
    seenCommunes.add(communeKey);
    const communeName = normalize(commune);
    if (!q || communeName.includes(q)) matches.push({
      value: { ref:"a:" + index, name: commune, commune, district, type:"commune" },
      rank: !q ? 1 : communeName === q ? 0 : communeName.startsWith(q) ? 1 : 3,
    });
  });
  matches.sort((a,b)=>a.rank-b.rank || a.value.name.localeCompare(b.value.name,"fr") ||
    a.value.district.localeCompare(b.value.district,"fr"));
  return matches.slice(0,Math.max(1,Math.min(limit,20))).map(row=>row.value);
}