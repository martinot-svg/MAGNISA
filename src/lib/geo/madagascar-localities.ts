import entries from "@/data/madagascar-localities.json";
import { REGISTRATION_REGIONS } from "@/lib/auth/magnisa-identity";

// Source: raherygino/madagascar-data (MIT, 2018), reconciled to the
// 24-region geography; this is a suggestion catalogue, not a legal registry.
type LocalityRow = [name: string, commune: string, district: string, regionCode: string];
export type LocalitySuggestion = {
  ref: string;
  name: string;
  commune: string;
  district: string;
  type: "fokontany" | "commune" | "city";
};
const rows = entries as LocalityRow[];

/** Curated major-city overlay supplementing the locality gazetteer. */
const majorCities: Array<{ name: string; regionCode: string }> = [
  { name: "Ambatondrazaka", regionCode: "901" },
  { name: "Moramanga", regionCode: "901" },
  { name: "Soanierana Ivongo", regionCode: "902" },
  { name: "Sainte-Marie", regionCode: "902" },
  { name: "Ambositra", regionCode: "903" },
  { name: "Fandriana", regionCode: "903" },
  { name: "Antananarivo", regionCode: "904" },
  { name: "Ambohidratrimo", regionCode: "904" },
  { name: "Fenoarivo Atsinanana", regionCode: "905" },
  { name: "Mananara Nord", regionCode: "905" },
  { name: "Maroantsetra", regionCode: "905" },
  { name: "Ambovombe", regionCode: "906" },
  { name: "Tsihombe", regionCode: "906" },
  { name: "Tolagnaro", regionCode: "907" },
  { name: "Amboasary Atsimo", regionCode: "907" },
  { name: "Toliara", regionCode: "908" },
  { name: "Sakaraha", regionCode: "908" },
  { name: "Betioky Atsimo", regionCode: "908" },
  { name: "Morombe", regionCode: "908" },
  { name: "Farafangana", regionCode: "909" },
  { name: "Vangaindrano", regionCode: "909" },
  { name: "Vondrozo", regionCode: "909" },
  { name: "Toamasina", regionCode: "910" },
  { name: "Brickaville", regionCode: "910" },
  { name: "Vatomandry", regionCode: "910" },
  { name: "Mahanoro", regionCode: "910" },
  { name: "Maevatanana", regionCode: "911" },
  { name: "Mahajanga", regionCode: "912" },
  { name: "Marovoay", regionCode: "912" },
  { name: "Tsiroanomandidy", regionCode: "913" },
  { name: "Fenoarivobe", regionCode: "913" },
  { name: "Antsiranana", regionCode: "914" },
  { name: "Ambilobe", regionCode: "914" },
  { name: "Nosy Be", regionCode: "914" },
  { name: "Ambanja", regionCode: "914" },
  { name: "Manakara", regionCode: "915" },
  { name: "Ikongo", regionCode: "915" },
  { name: "Fianarantsoa", regionCode: "916" },
  { name: "Ambalavao", regionCode: "916" },
  { name: "Ambohimahasoa", regionCode: "916" },
  { name: "Ihosy", regionCode: "917" },
  { name: "Iakora", regionCode: "917" },
  { name: "Miarinarivo", regionCode: "918" },
  { name: "Arivonimamo", regionCode: "918" },
  { name: "Maintirano", regionCode: "919" },
  { name: "Antsalova", regionCode: "919" },
  { name: "Morondava", regionCode: "920" },
  { name: "Miandrivazo", regionCode: "920" },
  { name: "Belo sur Tsiribihina", regionCode: "920" },
  { name: "Sambava", regionCode: "921" },
  { name: "Antalaha", regionCode: "921" },
  { name: "Andapa", regionCode: "921" },
  { name: "Vohemar", regionCode: "921" },
  { name: "Antsohihy", regionCode: "922" },
  { name: "Mandritsara", regionCode: "922" },
  { name: "Bealanana", regionCode: "922" },
  { name: "Antsirabe", regionCode: "923" },
  { name: "Betafo", regionCode: "923" },
  { name: "Antanifotsy", regionCode: "923" },
  { name: "Mananjary", regionCode: "924" },
  { name: "Nosy Varika", regionCode: "924" },
];
const normalize = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[-']/g," ")
  .replace(/\s+/g," ").trim();

export function resolveLocality(ref: string, regionCode: string): LocalitySuggestion | null {
  const match = /^(f|c):(\d{1,6})$/.exec(ref);
  if (!match || !REGISTRATION_REGIONS.some(r => r.code === regionCode)) return null;
  const index = Number(match[2]);
  if (!Number.isSafeInteger(index) || index < 0 || index >= rows.length) return null;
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
  if (!REGISTRATION_REGIONS.some(r => r.code === regionCode)) return [];
  const q = normalize(query.slice(0,80));
  if (q.length < 2) return [];
  const matches: Array<{ value: LocalitySuggestion; rank: number }> = [];
  for (const city of majorCities) {
    if (city.regionCode !== regionCode) continue;
    const cityName = normalize(city.name);
    if (!cityName.includes(q)) continue;
    matches.push({
      value: { ref: "mg-city:" + city.regionCode + ":" + encodeURIComponent(city.name),
        name: city.name, commune: city.name, district: city.name, type: "city" },
      rank: cityName === q ? -2 : cityName.startsWith(q) ? -1 : 0,
    });
  }
  const seenCommunes = new Set<string>();
  rows.forEach(([name, commune, district, code], index) => {
    if (code !== regionCode) return;
    const communeKey = normalize(commune + "|" + district);
    const communeName = normalize(commune);
    if (!seenCommunes.has(communeKey)) {
      seenCommunes.add(communeKey);
      if (communeName.includes(q)) matches.push({
        value: { ref:`c:${index}`, name: commune, commune, district, type:"commune" },
        rank: communeName === q ? 0 : communeName.startsWith(q) ? 1 : 3,
      });
    }
    const placeName = normalize(name);
    if (placeName.includes(q)) matches.push({
      value: { ref:`f:${index}`, name, commune, district, type:"fokontany" },
      rank: placeName === q ? 0 : placeName.startsWith(q) ? 2 : 4,
    });
  });
  matches.sort((a,b)=>a.rank-b.rank || a.value.name.localeCompare(b.value.name,"fr") ||
    a.value.district.localeCompare(b.value.district,"fr"));
  return matches.slice(0,Math.max(1,Math.min(limit,20))).map(row=>row.value);
}
