import { ORIGIN_UTM, type GeographicPoint, type Vec2 } from "../contracts";

/**
 * Runtime WGS84 → LISBOA local frame (+X east, +Z south, metres).
 *
 * Same transverse Mercator series (Snyder, USGS PP 1395) as the offline
 * pipeline in `tools/osm/projection.ts`; `geo.test.ts` cross-checks the two.
 * Landmarks, transit routes and missions author their anchors in latitude and
 * longitude so they can be audited against OpenStreetMap directly.
 */
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const K0 = 0.9996;
const FALSE_EASTING = 500000;
const CENTRAL_MERIDIAN = (-9 * Math.PI) / 180;
const DEG = Math.PI / 180;

function meridionalArc(phi: number): number {
  return (
    A *
    ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * phi -
      ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * E2 ** 3) / 3072) * Math.sin(6 * phi))
  );
}

export function geoToLocal(latitude: number, longitude: number): Vec2 {
  const phi = latitude * DEG;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);
  const n = A / Math.sqrt(1 - E2 * sinPhi * sinPhi);
  const t = tanPhi * tanPhi;
  const c = EP2 * cosPhi * cosPhi;
  const a = (longitude * DEG - CENTRAL_MERIDIAN) * cosPhi;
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
  return { x: easting - ORIGIN_UTM.easting, z: ORIGIN_UTM.northing - northing };
}

export function pointToLocal(point: GeographicPoint): Vec2 {
  return geoToLocal(point.latitude, point.longitude);
}
