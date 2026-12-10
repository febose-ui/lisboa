import type { BoundsXZ, Vec2 } from "./coordinates";
import type { RoadClass, TravelDirection } from "./roads";

export interface PolygonFootprint {
  readonly outer: readonly Vec2[];
  readonly holes: readonly (readonly Vec2[])[];
}

export interface GeoFeature {
  /** Stable OSM identifier, including the element type and any split suffix. */
  readonly id: string;
  readonly tags: Readonly<Record<string, string>>;
}

export interface GeoRoad extends GeoFeature {
  readonly nodeIds: readonly string[];
  readonly points: readonly Vec2[];
  readonly class: RoadClass;
  readonly lanes: number;
  readonly oneway: TravelDirection;
  readonly speedKph: number;
  readonly layer: number;
  readonly bridge: boolean;
  readonly tunnel: boolean;
}

export interface GeoArea extends GeoFeature {
  readonly footprint: PolygonFootprint;
}

export interface GeoPoint extends GeoFeature {
  readonly position: Vec2;
}

export interface GeoLine extends GeoFeature {
  readonly points: readonly Vec2[];
}

export interface HeightGrid {
  /** Coordinates of the edge samples, inclusive. */
  readonly bounds: BoundsXZ;
  readonly columns: number;
  readonly rows: number;
  /** Metres, row-major from minZ and minX, with null for missing source elevation. */
  readonly samples: readonly (number | null)[];
}

export interface GeoSource {
  readonly name: string;
  readonly url: string;
  readonly license: string;
  readonly attribution: string;
  readonly version?: string;
}

/** JSON format emitted by W01 and consumed by the chunk builder. */
export interface NormalizedWorldData {
  readonly contractVersion: string;
  readonly bounds: BoundsXZ;
  readonly sources: readonly GeoSource[];
  readonly roads: readonly GeoRoad[];
  readonly buildings: readonly GeoArea[];
  readonly landuse: readonly GeoArea[];
  readonly water: readonly GeoArea[];
  readonly rail: readonly GeoLine[];
  readonly pois: readonly GeoPoint[];
  readonly heightmap: HeightGrid;
}
