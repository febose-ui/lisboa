/**
 * Pure geography helpers for the W15 QA harnesses.
 *
 * Game coordinates follow `src/contracts`: X is metres east of the published
 * Praça do Comércio origin, Z is metres south of it and Y is up. The helpers
 * here convert between game metres, UTM 29N and WGS84, and between WGS84 and
 * Web Mercator tiles. Nothing in this file touches the DOM or the network so it
 * can be unit-tested and reused by the CLI harnesses.
 */
import proj4 from "proj4";
import type { BoundsXZ, GeographicPoint, Vec2 } from "../../src/contracts";

/** EPSG:32629 (UTM 29N) definition, matching the contract CRS. */
export const UTM_29N = "+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs";
export const WGS84 = "EPSG:4326";
export const UTM_CRS = "EPSG:32629";
export const OSM_TILE_SIZE = 256;
const EARTH_CIRCUMFERENCE_M = 40075016.686;

proj4.defs(UTM_CRS, UTM_29N);

export interface UtmOrigin {
  readonly easting: number;
  readonly northing: number;
}

export interface GeoBounds {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

export interface TileCoordinate {
  readonly x: number;
  readonly y: number;
}

export interface TileRange {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly zoom: number;
}

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite, got ${value}`);
  return value;
}

export function gameToUtm(point: Vec2, origin: UtmOrigin): { easting: number; northing: number } {
  return {
    easting: origin.easting + finite(point.x, "x"),
    northing: origin.northing - finite(point.z, "z"),
  };
}

export function utmToGame(easting: number, northing: number, origin: UtmOrigin): Vec2 {
  return {
    x: finite(easting, "easting") - origin.easting,
    z: origin.northing - finite(northing, "northing"),
  };
}

export function gameToLonLat(point: Vec2, origin: UtmOrigin): GeographicPoint {
  const { easting, northing } = gameToUtm(point, origin);
  const [longitude, latitude] = proj4(UTM_CRS, WGS84, [easting, northing]);
  return {
    longitude: finite(longitude ?? Number.NaN, "longitude"),
    latitude: finite(latitude ?? Number.NaN, "latitude"),
  };
}

export function lonLatToGame(point: GeographicPoint, origin: UtmOrigin): Vec2 {
  const [easting, northing] = proj4(WGS84, UTM_CRS, [point.longitude, point.latitude]);
  return utmToGame(
    finite(easting ?? Number.NaN, "easting"),
    finite(northing ?? Number.NaN, "northing"),
    origin,
  );
}

/** Geographic bounds that contain every corner of a game-space box. */
export function gameBoundsToGeoBounds(bounds: BoundsXZ, origin: UtmOrigin): GeoBounds {
  const corners = [
    gameToLonLat({ x: bounds.minX, z: bounds.minZ }, origin),
    gameToLonLat({ x: bounds.maxX, z: bounds.minZ }, origin),
    gameToLonLat({ x: bounds.minX, z: bounds.maxZ }, origin),
    gameToLonLat({ x: bounds.maxX, z: bounds.maxZ }, origin),
  ];
  return {
    south: Math.min(...corners.map((corner) => corner.latitude)),
    west: Math.min(...corners.map((corner) => corner.longitude)),
    north: Math.max(...corners.map((corner) => corner.latitude)),
    east: Math.max(...corners.map((corner) => corner.longitude)),
  };
}

/** Fractional Web Mercator tile position of a geographic point. */
export function lonLatToTile(point: GeographicPoint, zoom: number): TileCoordinate {
  const scale = 2 ** zoom;
  const latitude = Math.max(-85.05112878, Math.min(85.05112878, point.latitude));
  const radians = (latitude * Math.PI) / 180;
  return {
    x: ((point.longitude + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * scale,
  };
}

/** Geographic point at the north-west corner of an integer tile. */
export function tileToLonLat(tile: TileCoordinate, zoom: number): GeographicPoint {
  const scale = 2 ** zoom;
  const longitude = (tile.x / scale) * 360 - 180;
  const mercatorY = Math.PI - (2 * Math.PI * tile.y) / scale;
  return {
    longitude,
    latitude: (Math.atan(Math.sinh(mercatorY)) * 180) / Math.PI,
  };
}

export function tileBounds(tile: TileCoordinate, zoom: number): GeoBounds {
  const northWest = tileToLonLat(tile, zoom);
  const southEast = tileToLonLat({ x: tile.x + 1, y: tile.y + 1 }, zoom);
  return {
    north: northWest.latitude,
    west: northWest.longitude,
    south: southEast.latitude,
    east: southEast.longitude,
  };
}

/** Inclusive integer tile range covering a geographic box. */
export function tileRange(bounds: GeoBounds, zoom: number): TileRange {
  const limit = 2 ** zoom - 1;
  const northWest = lonLatToTile({ latitude: bounds.north, longitude: bounds.west }, zoom);
  const southEast = lonLatToTile({ latitude: bounds.south, longitude: bounds.east }, zoom);
  const clamp = (value: number) => Math.max(0, Math.min(limit, value));
  return {
    minX: clamp(Math.floor(northWest.x)),
    maxX: clamp(Math.floor(southEast.x)),
    minY: clamp(Math.floor(northWest.y)),
    maxY: clamp(Math.floor(southEast.y)),
    zoom,
  };
}

/** Ground metres per Web Mercator pixel at a latitude and zoom. */
export function metresPerPixel(latitude: number, zoom: number): number {
  return (
    (EARTH_CIRCUMFERENCE_M * Math.cos((latitude * Math.PI) / 180)) / (OSM_TILE_SIZE * 2 ** zoom)
  );
}

/** Pixel rectangle inside the stitched tile grid for a geographic box. */
export function tilePixelRect(
  bounds: GeoBounds,
  zoom: number,
): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const northWest = lonLatToTile({ latitude: bounds.north, longitude: bounds.west }, zoom);
  const southEast = lonLatToTile({ latitude: bounds.south, longitude: bounds.east }, zoom);
  return {
    x: northWest.x * OSM_TILE_SIZE,
    y: northWest.y * OSM_TILE_SIZE,
    width: (southEast.x - northWest.x) * OSM_TILE_SIZE,
    height: (southEast.y - northWest.y) * OSM_TILE_SIZE,
  };
}
