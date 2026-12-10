import { describe, expect, it } from "vitest";
import { ORIGIN, ORIGIN_UTM } from "../../src/contracts";
import {
  gameBoundsToGeoBounds,
  gameToLonLat,
  lonLatToGame,
  lonLatToTile,
  metresPerPixel,
  tileBounds,
  tilePixelRect,
  tileRange,
  utmToGame,
} from "./geo";

const origin = { easting: ORIGIN_UTM.easting, northing: ORIGIN_UTM.northing };

describe("game / UTM conversion", () => {
  it("places the game origin at the published Praça do Comércio coordinate", () => {
    const point = gameToLonLat({ x: 0, z: 0 }, origin);
    expect(point.latitude).toBeCloseTo(ORIGIN.latitude, 5);
    expect(point.longitude).toBeCloseTo(ORIGIN.longitude, 5);
  });

  it("maps positive X east and positive Z south", () => {
    const east = gameToLonLat({ x: 1000, z: 0 }, origin);
    const south = gameToLonLat({ x: 0, z: 1000 }, origin);
    expect(east.longitude).toBeGreaterThan(ORIGIN.longitude);
    expect(east.latitude).toBeCloseTo(ORIGIN.latitude, 4);
    expect(south.latitude).toBeLessThan(ORIGIN.latitude);
    expect(south.longitude).toBeCloseTo(ORIGIN.longitude, 4);
  });

  it("round-trips a game point through WGS84 within a millimetre", () => {
    const point = { x: 412.5, z: -318.75 };
    const roundTrip = lonLatToGame(gameToLonLat(point, origin), origin);
    expect(roundTrip.x).toBeCloseTo(point.x, 3);
    expect(roundTrip.z).toBeCloseTo(point.z, 3);
  });

  it("inverts UTM coordinates", () => {
    const game = utmToGame(ORIGIN_UTM.easting + 25, ORIGIN_UTM.northing - 50, origin);
    expect(game.x).toBeCloseTo(25, 9);
    expect(game.z).toBeCloseTo(50, 9);
  });
});

describe("Web Mercator tiles", () => {
  it("maps null island to the centre of zoom-0 tile space", () => {
    const tile = lonLatToTile({ latitude: 0, longitude: 0 }, 0);
    expect(tile.x).toBeCloseTo(0.5);
    expect(tile.y).toBeCloseTo(0.5);
  });

  it("describes the north-west tile of zoom 1", () => {
    const bounds = tileBounds({ x: 0, y: 0 }, 1);
    expect(bounds.north).toBeCloseTo(85.05112878, 6);
    expect(bounds.west).toBe(-180);
    expect(bounds.south).toBe(0);
    expect(bounds.east).toBe(0);
  });

  it("selects the tiles that contain a Lisbon box", () => {
    const bounds = { south: 38.7, west: -9.16, north: 38.72, east: -9.12 };
    const range = tileRange(bounds, 16);
    expect(range.minX).toBeLessThanOrEqual(range.maxX);
    expect(range.minY).toBeLessThanOrEqual(range.maxY);
    expect(range.maxX - range.minX).toBeLessThan(10);
    expect(range.maxY - range.minY).toBeLessThan(10);
    const rect = tilePixelRect(bounds, 16);
    expect(rect.width).toBeGreaterThan(100);
    expect(rect.height).toBeGreaterThan(100);
  });

  it("reports plausible ground resolution near Lisbon", () => {
    const resolution = metresPerPixel(ORIGIN.latitude, 16);
    expect(resolution).toBeGreaterThan(1.5);
    expect(resolution).toBeLessThan(2.2);
    expect(metresPerPixel(ORIGIN.latitude, 17)).toBeCloseTo(resolution / 2, 8);
  });

  it("expands game bounds to a geographic box containing every corner", () => {
    const geo = gameBoundsToGeoBounds({ minX: -250, minZ: -250, maxX: 250, maxZ: 250 }, origin);
    expect(geo.south).toBeLessThan(ORIGIN.latitude);
    expect(geo.north).toBeGreaterThan(ORIGIN.latitude);
    expect(geo.west).toBeLessThan(ORIGIN.longitude);
    expect(geo.east).toBeGreaterThan(ORIGIN.longitude);
  });
});
