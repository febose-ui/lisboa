import type { Vec3 } from "../contracts";
import { createTransitPath } from "./path";
import { createTransitRoute, type TransitRoute } from "./route";
import { FIXTURE_SOURCE, type TransitRouteSource } from "./sources";

/**
 * Original synthetic transit fixtures. They exercise loop and shuttle behaviour,
 * grades and boarding, but are not real Lisbon alignments or timetables. Real 28E,
 * Glória, Bica and Lavra geometry arrives through `routeFromGeoLine` during the
 * lead's integration pass (see `sources.ts`).
 */
export interface TransitFixtureSet {
  readonly tram: TransitRoute;
  readonly funiculars: readonly TransitRoute[];
  readonly attribution: "original-cc0";
}

function fixtureSource(line: string, name: string, mode: "tram" | "funicular"): TransitRouteSource {
  return {
    ...FIXTURE_SOURCE,
    key: `fixture:${line.toLowerCase().replaceAll(" ", "-")}`,
    line,
    mode,
    name,
  };
}

function circle(centerX: number, centerZ: number, radius: number, points: number): Vec3[] {
  const result: Vec3[] = [];
  for (let index = 0; index < points; index += 1) {
    const angle = (index / points) * Math.PI * 2;
    result.push({
      x: centerX + Math.cos(angle) * radius,
      y: Math.sin(angle * 2) * 0.8,
      z: centerZ + Math.sin(angle) * radius * 0.62,
    });
  }
  result.push({ ...result[0]! });
  return result;
}

function stopDistances(length: number, fractions: readonly number[]): number[] {
  return fractions.map((fraction) => Math.min(Math.max(length * fraction, 0.01), length - 0.01));
}

/**
 * Synthetic tram loop. Shape and stop spacing are invented; the fixture exists to
 * prove a recoverable loop follower with boarding, not to claim the real 28E.
 */
export function createTram28Fixture(): TransitRoute {
  const points = circle(240, 140, 92, 16);
  const length = createTransitPath(points).length;
  const distances = stopDistances(length, [0.1, 0.24, 0.4, 0.56, 0.72, 0.88]);
  return createTransitRoute({
    id: "fixture:tram-28-proxy",
    name: "Tram 28 profile fixture (synthetic loop)",
    mode: "tram",
    points,
    stops: distances.map((distanceM, index) => ({
      id: `tram-fixture-${index + 1}`,
      name: `Synthetic stop ${index + 1}`,
      distanceM,
    })),
    loopMode: "loop",
    cruiseSpeedMps: 7.5,
    accelerationMps2: 1.05,
    decelerationMps2: 1.3,
    dwellSeconds: 7,
    capacity: 42,
    provenance: "fixture",
    source: fixtureSource("28E", "Tram 28 synthetic profile fixture", "tram"),
  });
}

function funicular(
  id: string,
  name: string,
  origin: { x: number; z: number },
  length: number,
  rise: number,
  bend: number,
): TransitRoute {
  const points: Vec3[] = [];
  const segments = 8;
  for (let index = 0; index <= segments; index += 1) {
    const t = index / segments;
    points.push({
      x: origin.x + length * t,
      y: rise * t,
      z: origin.z + Math.sin(t * Math.PI) * bend,
    });
  }
  return createTransitRoute({
    id,
    name,
    mode: "funicular",
    points,
    stops: [
      { id: `${id}:lower`, name: `${name} · lower`, distanceM: 0, dwellSeconds: 12 },
      { id: `${id}:upper`, name: `${name} · upper`, distanceM: length - 0.5, dwellSeconds: 12 },
    ],
    loopMode: "shuttle",
    cruiseSpeedMps: 2.8,
    accelerationMps2: 0.65,
    decelerationMps2: 0.8,
    dwellSeconds: 12,
    capacity: 26,
    provenance: "fixture",
    source: fixtureSource(name, `${name} synthetic grade fixture`, "funicular"),
  });
}

/** Three synthetic steep shuttles standing in for Glória, Bica and Lavra profiles. */
export function createFunicularFixtures(): readonly TransitRoute[] {
  return [
    funicular("fixture:funicular-gloria", "Glória profile", { x: 20, z: 230 }, 230, 48, 6),
    funicular("fixture:funicular-bica", "Bica profile", { x: 90, z: 300 }, 190, 42, -5),
    funicular("fixture:funicular-lavra", "Lavra profile", { x: 160, z: 360 }, 210, 38, 4),
  ];
}

export function createTransitFixtureSet(): TransitFixtureSet {
  return {
    tram: createTram28Fixture(),
    funiculars: createFunicularFixtures(),
    attribution: "original-cc0",
  };
}
