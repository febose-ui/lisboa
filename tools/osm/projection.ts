import { GEOGRAPHIC_BOUNDS, ORIGIN_UTM } from "../../src/contracts/coordinates";
import type { BoundsXZ, GeographicPoint, Vec2 } from "../../src/contracts/coordinates";

/**
 * WGS84 / UTM zone 29N (EPSG:32629) projection and the LISBOA local game frame.
 *
 * The formulas are the standard transverse Mercator series (Snyder, "Map
 * Projections - A Working Manual", USGS PP 1395, pp. 60-64). They are
 * implemented here instead of delegating to proj4 so the pipeline has no
 * runtime projection dependency; `projection.test.ts` cross-checks every
 * result against proj4 2.23.0 and against the contract origin.
 */

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const K0 = 0.9996;
const FALSE_EASTING = 500000;
const CENTRAL_MERIDIAN = (-9 * Math.PI) / 180;
const DEG = Math.PI / 180;

export interface UtmCoordinate {
  readonly easting: number;
  readonly northing: number;
}

export interface ControlPoint {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly easting: number;
  readonly northing: number;
}

/**
 * Independent projection control points. Eastings and northings were produced
 * with the lead-pinned proj4 dependency (proj4 2.23.0, EPSG:4326 ->
 * EPSG:32629) and are checked against this implementation to millimetre level.
 */
export const CONTROL_POINTS: readonly ControlPoint[] = [
  {
    name: "Praca do Comercio (contract origin)",
    latitude: 38.707616,
    longitude: -9.13649,
    easting: 488132.601583,
    northing: 4284340.07058,
  },
  {
    name: "Belem Tower",
    latitude: 38.6916,
    longitude: -9.216,
    easting: 481215.249238,
    northing: 4282576.144925,
  },
  {
    name: "Cristo Rei",
    latitude: 38.6786,
    longitude: -9.1714,
    easting: 485091.258006,
    northing: 4281125.400327,
  },
  {
    name: "Monsanto viewpoint",
    latitude: 38.7286,
    longitude: -9.19,
    easting: 483484.893257,
    northing: 4286676.867243,
  },
  {
    name: "Lisbon Airport",
    latitude: 38.7742,
    longitude: -9.1342,
    easting: 488342.540288,
    northing: 4291728.350229,
  },
  {
    name: "Marques de Pombal",
    latitude: 38.7255,
    longitude: -9.15,
    easting: 486961.196401,
    northing: 4286326.418689,
  },
  {
    name: "bbox north-west",
    latitude: 38.78,
    longitude: -9.25,
    easting: 478285.168918,
    northing: 4292393.080267,
  },
  {
    name: "bbox north-east",
    latitude: 38.78,
    longitude: -9.12,
    easting: 489576.886627,
    northing: 4292370.244518,
  },
  {
    name: "bbox south-west",
    latitude: 38.68,
    longitude: -9.25,
    easting: 478254.875872,
    northing: 4281296.464033,
  },
  {
    name: "bbox south-east",
    latitude: 38.68,
    longitude: -9.12,
    easting: 489562.34606,
    northing: 4281273.646136,
  },
];

function meridionalArc(phi: number): number {
  return (
    A *
    ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * phi -
      ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * E2 ** 3) / 3072) * Math.sin(6 * phi))
  );
}

/** Forward WGS84 geographic degrees to UTM zone 29N metres. */
export function geographicToUtm({ latitude, longitude }: GeographicPoint): UtmCoordinate {
  const phi = latitude * DEG;
  const lambda = longitude * DEG;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);
  const n = A / Math.sqrt(1 - E2 * sinPhi * sinPhi);
  const t = tanPhi * tanPhi;
  const c = EP2 * cosPhi * cosPhi;
  const a = (lambda - CENTRAL_MERIDIAN) * cosPhi;

  const easting =
    FALSE_EASTING +
    K0 *
      n *
      (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5) / 120);

  const northing =
    K0 *
    (meridionalArc(phi) +
      n *
        tanPhi *
        (a ** 2 / 2 +
          ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6) / 720));

  return { easting, northing };
}

/** Inverse UTM zone 29N metres to WGS84 geographic degrees. */
export function utmToGeographic({ easting, northing }: UtmCoordinate): GeographicPoint {
  const x = easting - FALSE_EASTING;
  const y = northing;
  const m = y / K0;
  const mu = m / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const tanPhi1 = Math.tan(phi1);
  const c1 = EP2 * cosPhi1 * cosPhi1;
  const t1 = tanPhi1 * tanPhi1;
  const n1 = A / Math.sqrt(1 - E2 * sinPhi1 * sinPhi1);
  const r1 = (A * (1 - E2)) / (1 - E2 * sinPhi1 * sinPhi1) ** 1.5;
  const d = x / (n1 * K0);

  const latitude =
    phi1 -
    ((n1 * tanPhi1) / r1) *
      (d ** 2 / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * EP2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * EP2 - 3 * c1 * c1) * d ** 6) / 720);

  const longitude =
    CENTRAL_MERIDIAN +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * EP2 + 24 * t1 * t1) * d ** 5) / 120) /
      cosPhi1;

  return { latitude: latitude / DEG, longitude: longitude / DEG };
}

/** WGS84 geographic degrees to the LISBOA local metre frame (+X east, +Z south). */
export function geographicToLocal(point: GeographicPoint): Vec2 {
  const { easting, northing } = geographicToUtm(point);
  return { x: easting - ORIGIN_UTM.easting, z: ORIGIN_UTM.northing - northing };
}

/** LISBOA local metre frame back to WGS84 geographic degrees. */
export function localToGeographic({ x, z }: Vec2): GeographicPoint {
  return utmToGeographic({
    easting: x + ORIGIN_UTM.easting,
    northing: ORIGIN_UTM.northing - z,
  });
}

export interface ProjectedExtent {
  /** Un-snapped extent of the geographic contract bbox in local metres. */
  readonly raw: BoundsXZ;
  /** Extent snapped outwards to a regular grid of `stepMetres`. */
  readonly snapped: BoundsXZ;
  readonly stepMetres: number;
}

/**
 * Project the contract geographic bbox. Latitude/longitude edges are not
 * straight in UTM, so the perimeter is sampled and the extremes are kept.
 */
export function projectedExtent(stepMetres = 30, samplesPerEdge = 128): ProjectedExtent {
  const { south, west, north, east } = GEOGRAPHIC_BOUNDS;
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  const consider = (latitude: number, longitude: number): void => {
    const { x, z } = geographicToLocal({ latitude, longitude });
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };

  for (let i = 0; i <= samplesPerEdge; i += 1) {
    const t = i / samplesPerEdge;
    consider(south, west + (east - west) * t);
    consider(north, west + (east - west) * t);
    consider(south + (north - south) * t, west);
    consider(south + (north - south) * t, east);
  }

  const raw: BoundsXZ = { minX, minZ, maxX, maxZ };
  const snapped: BoundsXZ = {
    minX: Math.floor(minX / stepMetres) * stepMetres,
    minZ: Math.floor(minZ / stepMetres) * stepMetres,
    maxX: Math.ceil(maxX / stepMetres) * stepMetres,
    maxZ: Math.ceil(maxZ / stepMetres) * stepMetres,
  };
  return { raw, snapped, stepMetres };
}

/** Check the built-in control points against the contract origin frame. */
export interface ControlCheck {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly expected: { readonly easting: number; readonly northing: number };
  readonly computed: UtmCoordinate;
  readonly errorMm: number;
}

export function verifyControlPoints(): ControlCheck[] {
  return CONTROL_POINTS.map((control) => {
    const computed = geographicToUtm(control);
    const errorMm =
      Math.hypot(computed.easting - control.easting, computed.northing - control.northing) * 1000;
    return {
      name: control.name,
      latitude: control.latitude,
      longitude: control.longitude,
      expected: { easting: control.easting, northing: control.northing },
      computed,
      errorMm,
    };
  });
}

/** True when a local-frame point lies in a half-open X/Z bounds rectangle. */
export function boundsContain(bounds: BoundsXZ, point: Vec2): boolean {
  return (
    point.x >= bounds.minX &&
    point.x < bounds.maxX &&
    point.z >= bounds.minZ &&
    point.z < bounds.maxZ
  );
}
