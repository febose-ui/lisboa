/**
 * Route provenance. W11 ships synthetic fixture alignments only; real 28E,
 * Glória, Bica and Lavra alignments are lead-owned integration data. The records
 * below are candidate sources (not imported geometry) so the difference between a
 * fixture and a verified real route stays explicit in code and in the demo.
 */
export type SourceVerification = "verified" | "candidate" | "fixture";

export interface TransitRouteSource {
  readonly key: string;
  readonly line: string;
  readonly mode: "tram" | "funicular";
  readonly name: string;
  readonly url: string;
  readonly license: string;
  readonly attribution: string;
  readonly verification: SourceVerification;
  /** True only when this repository contains the projected alignment. */
  readonly alignmentIncluded: boolean;
  readonly notes: string;
}

export const FIXTURE_SOURCE: TransitRouteSource = {
  key: "fixture:lisboa-w11",
  line: "fixture",
  mode: "tram",
  name: "LISBOA W11 synthetic transit fixture",
  url: "",
  license: "CC0-1.0",
  attribution: "Original synthetic fixture, LISBOA W11",
  verification: "fixture",
  alignmentIncluded: true,
  notes: "Synthetic metres near the game origin; not a Lisbon alignment or a real timetable.",
};

/**
 * Candidate sources for the lead's real-data pass. None of these alignments are
 * loaded by this worker: the lead projects OSM route relations to the contract
 * frame and injects a `GeoLine`. OSM data requires ODbL attribution; Carris pages
 * are references for line identity and termini, not an open geometry licence.
 */
export const ROUTE_SOURCES: readonly TransitRouteSource[] = [
  {
    key: "tram-28e",
    line: "28E",
    mode: "tram",
    name: "Tram 28E · Martim Moniz to Campo de Ourique",
    url: "https://www.openstreetmap.org/",
    license: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
    verification: "candidate",
    alignmentIncluded: false,
    notes:
      "Lead should query the OSM route relation for line 28E, project it with proj4 EPSG:32629, and pass it as GeoLine. Carris (https://www.carris.pt/) is the reference for the current line identity/termini.",
  },
  {
    key: "funicular-gloria",
    line: "Glória",
    mode: "funicular",
    name: "Elevador da Glória · Restauradores to São Pedro de Alcântara",
    url: "https://www.openstreetmap.org/",
    license: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
    verification: "candidate",
    alignmentIncluded: false,
    notes:
      "Steep shuttle fixture only. The lead resolves the OSM way geometry and grade; Carris is the operator reference.",
  },
  {
    key: "funicular-bica",
    line: "Bica",
    mode: "funicular",
    name: "Elevador da Bica · Rua de São Paulo to Largo do Calhariz",
    url: "https://www.openstreetmap.org/",
    license: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
    verification: "candidate",
    alignmentIncluded: false,
    notes:
      "Steep shuttle fixture only. Route relation and station positions remain lead integration data.",
  },
  {
    key: "funicular-lavra",
    line: "Lavra",
    mode: "funicular",
    name: "Elevador do Lavra · Largo da Anunciada to Travessa Câmara Pestana",
    url: "https://www.openstreetmap.org/",
    license: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
    verification: "candidate",
    alignmentIncluded: false,
    notes:
      "Steep shuttle fixture only. The real rail alignment, tunnel and grade are not present in this checkout.",
  },
];

export function sourceByKey(key: string): TransitRouteSource | undefined {
  return ROUTE_SOURCES.find((source) => source.key === key);
}

/** Human-readable provenance for logs and the demo panel. */
export function describeSource(source: TransitRouteSource): string {
  if (source.verification === "fixture") {
    return `${source.name} · ${source.license} · synthetic alignment`;
  }
  const imported = source.alignmentIncluded ? "alignment included" : "alignment not loaded";
  return `${source.name} · ${source.verification} source · ${source.license} · ${source.attribution} · ${imported}`;
}
