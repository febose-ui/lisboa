import type { RoadClass, RoadEdge, Vec2, WorldChunk } from "../contracts";

/** Road classes a car may be placed on or recovered to. */
export const DRIVABLE: ReadonlySet<RoadClass> = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
  "service",
]);

export const ANY_ROAD: ReadonlySet<RoadClass> = new Set([...DRIVABLE, "pedestrian", "path"]);

export interface RoadSnap {
  readonly x: number;
  readonly z: number;
  /** Heading along the edge (radians about +Y, zero facing −Z). */
  readonly heading: number;
  readonly distance: number;
  readonly edge: RoadEdge;
}

export interface SnapOptions {
  readonly maxDistance?: number;
  readonly classes?: ReadonlySet<RoadClass>;
  /** Skip bridges and tunnels, whose decks do not follow the terrain. */
  readonly groundOnly?: boolean;
  readonly filter?: (edge: RoadEdge) => boolean;
}

export function headingOf(dx: number, dz: number) {
  return Math.atan2(-dx, -dz);
}

/** Nearest point on any loaded drivable road, with the edge heading at that point. */
export function nearestRoad(
  chunks: Iterable<WorldChunk>,
  point: Vec2,
  options: SnapOptions = {},
): RoadSnap | undefined {
  const maxDistance = options.maxDistance ?? 250;
  const classes = options.classes ?? DRIVABLE;
  let best: RoadSnap | undefined;
  let bestSquared = maxDistance * maxDistance;
  for (const chunk of chunks) {
    const b = chunk.bounds;
    const outside =
      Math.max(b.minX - point.x, 0, point.x - b.maxX) ** 2 +
      Math.max(b.minZ - point.z, 0, point.z - b.maxZ) ** 2;
    if (outside > bestSquared) continue;
    for (const edge of chunk.roads) {
      if (!classes.has(edge.class)) continue;
      if (options.groundOnly && (edge.bridge || edge.tunnel || edge.layer !== 0)) continue;
      if (options.filter && !options.filter(edge)) continue;
      for (let i = 1; i < edge.points.length; i++) {
        const a = edge.points[i - 1]!;
        const c = edge.points[i]!;
        const dx = c.x - a.x;
        const dz = c.z - a.z;
        const lengthSquared = dx * dx + dz * dz;
        if (lengthSquared < 1e-6) continue;
        const t = Math.min(
          1,
          Math.max(0, ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared),
        );
        const x = a.x + dx * t;
        const z = a.z + dz * t;
        const squared = (point.x - x) ** 2 + (point.z - z) ** 2;
        if (squared < bestSquared) {
          bestSquared = squared;
          best = { x, z, heading: headingOf(dx, dz), distance: Math.sqrt(squared), edge };
        }
      }
    }
  }
  return best;
}

/** One candidate per ground-level edge and 20 m of it, nearest first. */
export function roadsAround(
  chunks: Iterable<WorldChunk>,
  point: Vec2,
  reach: number,
  classes: ReadonlySet<RoadClass> = DRIVABLE,
) {
  const found: { x: number; z: number; heading: number; distance: number }[] = [];
  for (const chunk of chunks) {
    const b = chunk.bounds;
    const gapX = Math.max(b.minX - point.x, 0, point.x - b.maxX);
    const gapZ = Math.max(b.minZ - point.z, 0, point.z - b.maxZ);
    if (Math.hypot(gapX, gapZ) > reach) continue;
    for (const edge of chunk.roads) {
      if (!classes.has(edge.class) || edge.bridge || edge.tunnel || edge.layer !== 0) continue;
      for (let i = 1; i < edge.points.length; i++) {
        const a = edge.points[i - 1]!;
        const c = edge.points[i]!;
        const dx = c.x - a.x;
        const dz = c.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 0.001) continue;
        const parts = Math.ceil(length / 20);
        for (let part = 0; part < parts; part++) {
          const t = (part + 0.5) / parts;
          const x = a.x + dx * t;
          const z = a.z + dz * t;
          const distance = Math.hypot(x - point.x, z - point.z);
          if (distance <= reach) found.push({ x, z, heading: headingOf(dx, dz), distance });
        }
      }
    }
  }
  return found.sort((a, b) => a.distance - b.distance);
}

function insideRing(point: Vec2, ring: readonly Vec2[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > point.z !== b.z > point.z) {
      const x = ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

/** True when the point lies inside a loaded building footprint (padded by `margin`). */
export function insideBuilding(
  chunks: Iterable<Pick<WorldChunk, "bounds" | "buildings">>,
  point: Vec2,
  margin = 0,
) {
  const probes =
    margin > 0
      ? [
          point,
          { x: point.x + margin, z: point.z },
          { x: point.x - margin, z: point.z },
          { x: point.x, z: point.z + margin },
          { x: point.x, z: point.z - margin },
        ]
      : [point];
  for (const chunk of chunks) {
    const b = chunk.bounds;
    if (
      point.x < b.minX - margin ||
      point.x > b.maxX + margin ||
      point.z < b.minZ - margin ||
      point.z > b.maxZ + margin
    )
      continue;
    for (const building of chunk.buildings) {
      // A mass lifted on min_height (an arcade's upper floors, a covered
      // passage) leaves the ground under it open.
      if ((Number.parseFloat(building.tags.min_height ?? "0") || 0) >= 2.5) continue;
      const ring = building.footprint.outer;
      for (const probe of probes) {
        if (insideRing(probe, ring) && !building.footprint.holes.some((h) => insideRing(probe, h)))
          return true;
      }
    }
  }
  return false;
}

/** True when the point lies in a loaded river, dock or pond outline. */
export function insideWater(chunks: Iterable<Pick<WorldChunk, "bounds" | "water">>, point: Vec2) {
  for (const { bounds: b, water } of chunks) {
    if (point.x < b.minX || point.x > b.maxX || point.z < b.minZ || point.z > b.maxZ) continue;
    for (const { footprint } of water)
      if (insideRing(point, footprint.outer) && !footprint.holes.some((h) => insideRing(point, h)))
        return true;
  }
  return false;
}

/**
 * True when `point` is inside a building footprint that no mapped ground road
 * passes through near it. OSM routes streets through archways and gateways
 * (Arco Escuro, the Praça do Comércio wing passages), so a car there is on the
 * street, not stuck in the building.
 */
export function stuckInBuilding(chunks: Iterable<WorldChunk>, point: Vec2, passageWidth = 3.5) {
  const list = [...chunks];
  if (!insideBuilding(list, point)) return false;
  const road = nearestRoad(list, point, { groundOnly: true, maxDistance: passageWidth });
  return !road || !insideBuilding(list, road);
}

/**
 * Where to put a car (or a person) asked to stand at `point`: the point itself
 * when it is clear ground, otherwise the nearest ground-level drivable road.
 */
export function safeGroundPoint(
  chunks: Iterable<WorldChunk>,
  point: Vec2,
  heading: number,
  margin = 1.6,
): { x: number; z: number; heading: number; snapped: boolean } {
  const list = [...chunks];
  if (!insideBuilding(list, point, margin)) return { ...point, heading, snapped: false };
  const road = nearestRoad(list, point, { groundOnly: true, maxDistance: 400 });
  if (!road) return { ...point, heading, snapped: false };
  return { x: road.x, z: road.z, heading: road.heading, snapped: true };
}
