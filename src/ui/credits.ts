import type { GeoSource } from "../contracts";
import type { UiStringKey } from "./strings";

export interface CreditEntry {
  readonly id: string;
  readonly nameKey: UiStringKey;
  readonly valueKey: UiStringKey;
  readonly licenceKey: UiStringKey;
  readonly url?: string;
}

export const CREDIT_ENTRIES: readonly CreditEntry[] = [
  {
    id: "osm",
    nameKey: "creditsOsm",
    valueKey: "creditsOsmValue",
    licenceKey: "creditsOsmLicence",
    url: "https://www.openstreetmap.org/copyright",
  },
  {
    id: "copernicus",
    nameKey: "creditsCopernicus",
    valueKey: "creditsCopernicusValue",
    licenceKey: "creditsCopernicusLicence",
    url: "https://www.copernicus.eu/en/access-data/copernicus-services/catalogue/copernicus-dem",
  },
  {
    id: "polyhaven",
    nameKey: "creditsPolyHaven",
    valueKey: "creditsPolyHavenValue",
    licenceKey: "creditsPolyHavenLicence",
    url: "https://polyhaven.com/license",
  },
  {
    id: "arvoredo",
    nameKey: "creditsArvoredo",
    valueKey: "creditsArvoredoValue",
    licenceKey: "creditsArvoredoLicence",
    url: "https://dados.cm-lisboa.pt/en/dataset/arvoredo",
  },
  {
    id: "candeeiros",
    nameKey: "creditsCandeeiros",
    valueKey: "creditsCandeeirosValue",
    licenceKey: "creditsCandeeirosLicence",
    url: "https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica",
  },
  {
    id: "mapzen",
    nameKey: "creditsMapzen",
    valueKey: "creditsMapzenValue",
    licenceKey: "creditsMapzenLicence",
    url: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
  },
  {
    id: "original",
    nameKey: "creditsOriginal",
    valueKey: "creditsOriginalValue",
    licenceKey: "creditsOriginalLicence",
  },
];

const CREDITED_SOURCE = /openstreetmap|copernicus|poly\s*haven|arvoredo|candeeiros|mapzen|tilezen/i;

/** Manifest sources already covered by the static credit cards. */
export function manifestSourceIsCredited(source: GeoSource): boolean {
  return CREDITED_SOURCE.test(source.name) || CREDITED_SOURCE.test(source.url ?? "");
}

export function uncreditedSources(sources: readonly GeoSource[]): GeoSource[] {
  return sources.filter((source) => !manifestSourceIsCredited(source));
}
