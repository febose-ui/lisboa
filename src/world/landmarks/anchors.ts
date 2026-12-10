import type { GeoSource, Vec2 } from "../../contracts";
import { surveyFootprint, type FootprintSurvey, type GroundResolveOptions } from "./survey";

/**
 * Surveyed footprints for the Lisbon landmarks that W06 models.
 *
 * The rings are OpenStreetMap building outlines (ODbL 1.0) captured with the
 * lead's `osm_base 2026-12-10T12:22:00Z` extract. They are data, not art: they
 * only pin each original model to its real footprint, centre and yaw. All
 * geometry, materials and sculpture in this folder are original.
 */
export const OSM_LANDMARK_SOURCE: GeoSource = {
  name: "OpenStreetMap",
  url: "https://www.openstreetmap.org/copyright",
  license: "Open Data Commons Open Database License (ODbL) 1.0",
  attribution: "© OpenStreetMap contributors",
  version: "osm_base 2026-12-10T12:22:00Z",
};

export interface LandmarkSurveyDefinition {
  readonly osmId: string;
  readonly name: string;
  readonly nameEn: string;
  /** Authored model height in metres, not the OSM `height` tag. */
  readonly heightM: number;
  /** Outward normal of the public facade, game X/Z. Normalized on use. */
  readonly frontage: Vec2;
  readonly ring: readonly Vec2[];
}

/**
 * `way/41683195`, Arco do Triunfo da Rua Augusta. Centroid X -28.125,
 * Z -91.699, i.e. the -28 / -92 m landmark quoted in the lead brief.
 */
export const ARCO_DA_RUA_AUGUSTA: LandmarkSurveyDefinition = {
  osmId: "way/41683195",
  name: "Arco da Rua Augusta",
  nameEn: "Rua Augusta Arch",
  heightM: 30,
  // Rua Augusta runs from (-30, -99) to (-26, -85.2); south is the square side.
  frontage: { x: 4, z: 13.8 },
  ring: [
    { x: -20.707, z: -101.875 },
    { x: -25.352, z: -100.451 },
    { x: -30.005, z: -99.015 },
    { x: -30.014, z: -99.015 },
    { x: -35.094, z: -97.447 },
    { x: -40.087, z: -95.912 },
    { x: -38.582, z: -91.05 },
    { x: -37.206, z: -86.62 },
    { x: -36.583, z: -84.611 },
    { x: -36.046, z: -82.89 },
    { x: -34.985, z: -83.221 },
    { x: -34.786, z: -82.577 },
    { x: -34.16, z: -82.765 },
    { x: -33.537, z: -80.733 },
    { x: -30.362, z: -81.716 },
    { x: -30.967, z: -83.67 },
    { x: -30.254, z: -83.891 },
    { x: -26.035, z: -85.194 },
    { x: -21.816, z: -86.486 },
    { x: -21.173, z: -86.685 },
    { x: -20.567, z: -84.731 },
    { x: -17.209, z: -85.769 },
    { x: -17.746, z: -87.49 },
    { x: -17.041, z: -87.7 },
    { x: -17.24, z: -88.321 },
    { x: -16.562, z: -88.531 },
    { x: -17.211, z: -90.607 },
    { x: -17.825, z: -92.594 },
    { x: -19.175, z: -96.946 },
  ],
};

/**
 * `way/24341353`, Torre de Belém. The ring covers the bastion, the terrace and
 * the tower block; the model keeps its square tower inside that outline.
 */
export const TORRE_DE_BELEM: LandmarkSurveyDefinition = {
  osmId: "way/24341353",
  name: "Torre de Belém",
  nameEn: "Belém Tower",
  heightM: 30,
  // The bastion overlooks the Tagus to the west-southwest.
  frontage: { x: -24.75, z: -4.4 },
  ring: [
    { x: -6894.994, z: 1745.658 },
    { x: -6895.452, z: 1748.364 },
    { x: -6895.911, z: 1751.104 },
    { x: -6901.44, z: 1750.192 },
    { x: -6902.146, z: 1754.452 },
    { x: -6896.66, z: 1755.386 },
    { x: -6900.901, z: 1780.032 },
    { x: -6909.644, z: 1784.95 },
    { x: -6919.198, z: 1783.163 },
    { x: -6925.65, z: 1775.602 },
    { x: -6921.541, z: 1751.454 },
    { x: -6917.272, z: 1752.141 },
    { x: -6916.029, z: 1752.333 },
    { x: -6915.809, z: 1750.968 },
    { x: -6915.35, z: 1748.206 },
    { x: -6914.397, z: 1742.461 },
    { x: -6909.085, z: 1743.339 },
    { x: -6906.295, z: 1743.789 },
    { x: -6900.54, z: 1744.735 },
  ],
};

export const LANDMARK_SURVEY_DEFINITIONS = [ARCO_DA_RUA_AUGUSTA, TORRE_DE_BELEM] as const;

/** Inscription carved on the Rua Augusta arch attic (public-domain Latin). */
export const ARCO_INSCRIPTION = "VIRTVTIBVS MAIORVM VT SIT OMNIBVS DOCVMENTO";

export function surveyDefinition(
  definition: LandmarkSurveyDefinition,
  options: GroundResolveOptions = {},
): FootprintSurvey {
  return surveyFootprint(definition.ring, {
    id: definition.osmId,
    name: definition.name,
    frontage: definition.frontage,
    ...options,
  });
}
