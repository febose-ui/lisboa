/**
 * The hour-by-hour rhythm of Lisbon's pavements (R7 C9).
 *
 * Crowds used to follow one daylight curve everywhere, so Bairro Alto at
 * midnight was as empty as Monsanto. Commuters now fill Baixa, the Avenida and
 * the Cais do Sodré station at the two rush hours, and the night belongs to
 * Bairro Alto, Bica, Cais do Sodré and Santos until well after two.
 */

const BUSY = new Set(["baixa", "chiado", "cais-do-sodre"]);
const QUIET = new Set(["monsanto", "almada"]);
const COMMUTER = new Set([
  "baixa",
  "avenida",
  "marques",
  "cais-do-sodre",
  "santa-apolonia",
  "rato",
]);
const NIGHTLIFE = new Set(["bairro-alto", "bica", "cais-do-sodre", "santos", "principe-real"]);
const TOURIST = new Set(["belem"]);

/** A smooth bump of height 1 at `centre`, zero beyond `half` hours away. */
function bump(hour: number, centre: number, half: number) {
  let d = Math.abs(hour - centre);
  d = Math.min(d, 24 - d);
  return d >= half ? 0 : 0.5 + 0.5 * Math.cos((d / half) * Math.PI);
}

/** People per street spawn in `district` at `hour` (0–24). */
export function pedestrianDemand(district: string, hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const day = Math.max(0, Math.sin(((h - 6) / 17) * Math.PI));
  const base = BUSY.has(district) ? 24 : QUIET.has(district) ? 5 : 13;
  let people = 4 + day * base;
  if (COMMUTER.has(district)) people += 10 * (bump(h, 8.6, 1.4) + bump(h, 18.4, 1.6));
  if (TOURIST.has(district)) people += 11 * bump(h, 14.8, 5.2);
  if (NIGHTLIFE.has(district)) people += 22 * bump(h, 0.3, 3.6);
  return Math.round(people);
}

export const STREET_MUSIC_DISTRICTS: ReadonlySet<string> = new Set([
  "alfama",
  "baixa",
  "chiado",
  "castelo",
  "bairro-alto",
]);

/** Whether buskers play in `district` at `hour`: from mid-morning into the late evening. */
export function buskersPlay(district: string, hour: number) {
  const h = ((hour % 24) + 24) % 24;
  if (!STREET_MUSIC_DISTRICTS.has(district)) return false;
  return district === "bairro-alto" ? h >= 18 || h < 1.5 : h >= 10 && h < 22.5;
}
