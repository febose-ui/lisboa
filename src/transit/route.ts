import type { GeoLine, Vec3 } from "../contracts";
import { createTransitPath, pointsFromGeoLine, type TransitPath } from "./path";
import { FIXTURE_SOURCE, type TransitRouteSource } from "./sources";

export type TransitMode = "tram" | "funicular";
export type RouteProvenance = "fixture" | "imported";
export type RouteLoopMode = "loop" | "shuttle";
export type StopMode = "all" | "request";

export interface TransitStop {
  readonly id: string;
  readonly name: string;
  /** Distance from the start of the alignment in metres, within [0, length]. */
  readonly distanceM: number;
  readonly boardable: boolean;
  /** Optional override for how long the doors stay open here. */
  readonly dwellSeconds?: number;
}

export interface TransitStopInput {
  readonly id: string;
  readonly name: string;
  readonly distanceM?: number;
  readonly boardable?: boolean;
  readonly dwellSeconds?: number;
}

export interface TransitRouteOptions {
  readonly id: string;
  readonly name: string;
  readonly mode: TransitMode;
  readonly points: readonly Vec3[];
  readonly stops: readonly TransitStopInput[];
  readonly loopMode?: RouteLoopMode;
  readonly stopMode?: StopMode;
  readonly cruiseSpeedMps?: number;
  readonly accelerationMps2?: number;
  readonly decelerationMps2?: number;
  readonly dwellSeconds?: number;
  readonly capacity?: number;
  readonly provenance?: RouteProvenance;
  readonly source?: TransitRouteSource;
}

export interface TransitRoute {
  readonly id: string;
  readonly name: string;
  readonly mode: TransitMode;
  readonly path: TransitPath;
  readonly points: readonly Vec3[];
  readonly lengthM: number;
  readonly stops: readonly TransitStop[];
  readonly loopMode: RouteLoopMode;
  readonly stopMode: StopMode;
  readonly cruiseSpeedMps: number;
  readonly accelerationMps2: number;
  readonly decelerationMps2: number;
  readonly dwellSeconds: number;
  readonly capacity: number;
  readonly provenance: RouteProvenance;
  readonly source: TransitRouteSource;
}

function positive(value: number | undefined, fallback: number, minimum: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(minimum, value);
}

function resolveStops(
  inputs: readonly TransitStopInput[],
  length: number,
  loop: boolean,
): TransitStop[] {
  if (inputs.length === 0) throw new Error("Transit route needs at least one stop");
  const seen = new Set<string>();
  const stops: TransitStop[] = [];
  for (const [index, input] of inputs.entries()) {
    if (!input.id || seen.has(input.id)) {
      throw new Error(`Transit stop ${index} needs a unique non-empty id`);
    }
    seen.add(input.id);
    const fallback = inputs.length === 1 ? 0 : (index / (inputs.length - 1)) * length;
    let distanceM = input.distanceM ?? fallback;
    if (!Number.isFinite(distanceM)) distanceM = fallback;
    distanceM = Math.min(Math.max(distanceM, 0), length);
    const dwellSeconds =
      input.dwellSeconds !== undefined && Number.isFinite(input.dwellSeconds)
        ? Math.max(0, input.dwellSeconds)
        : undefined;
    stops.push({
      id: input.id,
      name: input.name || input.id,
      distanceM,
      boardable: input.boardable ?? true,
      ...(dwellSeconds !== undefined ? { dwellSeconds } : {}),
    });
  }
  stops.sort((a, b) => a.distanceM - b.distanceM || a.id.localeCompare(b.id));
  if (loop) {
    for (const stop of stops) {
      if (stop.distanceM <= 0 || stop.distanceM >= length - 1e-6) {
        throw new Error(
          `Loop route stop ${stop.id} must sit strictly inside (0, ${length.toFixed(2)})`,
        );
      }
    }
  }
  return stops;
}

/** Builds an immutable route from path points. Imported routes must name a source. */
export function createTransitRoute(options: TransitRouteOptions): TransitRoute {
  const path = createTransitPath(options.points);
  if (path.length < 1) throw new Error(`Transit route ${options.id} needs a non-zero length`);
  const loopMode = options.loopMode ?? (options.mode === "funicular" ? "shuttle" : "loop");
  const provenance = options.provenance ?? "fixture";
  const source = options.source ?? FIXTURE_SOURCE;
  if (provenance === "imported" && source.verification === "fixture") {
    throw new Error(`Imported route ${options.id} needs a non-fixture source record`);
  }
  const stops = resolveStops(options.stops, path.length, loopMode === "loop");
  return {
    id: options.id,
    name: options.name,
    mode: options.mode,
    path,
    points: path.points,
    lengthM: path.length,
    stops,
    loopMode,
    stopMode: options.stopMode ?? "all",
    cruiseSpeedMps: positive(options.cruiseSpeedMps, options.mode === "tram" ? 8 : 2.6, 0.5),
    accelerationMps2: positive(options.accelerationMps2, 1.1, 0.1),
    decelerationMps2: positive(options.decelerationMps2, 1.4, 0.1),
    dwellSeconds: positive(options.dwellSeconds, options.mode === "tram" ? 9 : 14, 0.5),
    capacity: Math.floor(positive(options.capacity, options.mode === "tram" ? 48 : 30, 1)),
    provenance,
    source,
  };
}

/** Convenience for lead integration: contract `GeoLine` in, follower-ready route out. */
export function routeFromGeoLine(
  line: GeoLine,
  options: Omit<TransitRouteOptions, "points"> & {
    readonly defaultY?: number;
    readonly elevation?: (x: number, z: number) => number;
  },
): TransitRoute {
  const points = pointsFromGeoLine(line, {
    defaultY: options.defaultY,
    elevation: options.elevation,
  });
  return createTransitRoute({ ...options, points });
}

export function describeRoute(route: TransitRoute): string {
  const source = route.source;
  return `${route.name} [${route.mode}/${route.loopMode}] · ${route.provenance} · ${source.verification} · ${source.license}`;
}
