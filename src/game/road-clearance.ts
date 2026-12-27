import type { GeoArea, RoadClass, RoadEdge, Vec2 } from "../contracts";

/**
 * OSM sometimes maps a building footprint under a street that runs over it on
 * a viaduct or vault (Rua do Alecrim over Rua Nova do Carvalho). The streamed
 * world puts that street on the terrain, so the extruded building walls it
 * off. These through-road classes never legitimately run through a solid
 * building at grade; passages are tagged as tunnels and are skipped.
 */
const THROUGH_ROADS = new Set<RoadClass>([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
]);

function insideRing(p: Vec2, ring: readonly Vec2[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x)
      inside = !inside;
  }
  return inside;
}

function insideFootprint(p: Vec2, building: GeoArea) {
  const { outer, holes } = building.footprint;
  return insideRing(p, outer) && !holes.some((hole) => insideRing(p, hole));
}

/**
 * Ids of buildings that a drivable through road crosses for at least
 * `minLength` metres of centreline (sampled every metre).
 */
export function buildingsAcrossRoads(
  buildings: readonly GeoArea[],
  roads: readonly RoadEdge[],
  minLength = 8,
): Set<string> {
  const boxes = buildings.map((building) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const q of building.footprint.outer) {
      minX = Math.min(minX, q.x);
      maxX = Math.max(maxX, q.x);
      minZ = Math.min(minZ, q.z);
      maxZ = Math.max(maxZ, q.z);
    }
    return { building, minX, maxX, minZ, maxZ };
  });
  const lengths = new Map<string, number>();
  for (const road of roads) {
    if (
      !THROUGH_ROADS.has(road.class) ||
      road.bridge ||
      road.layer !== 0 ||
      road.tunnel ||
      !road.lanes
    )
      continue;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1]!;
      const b = road.points[i]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.round(length));
      const piece = length / steps;
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        for (const box of boxes) {
          if (p.x < box.minX || p.x > box.maxX || p.z < box.minZ || p.z > box.maxZ) continue;
          if (!insideFootprint(p, box.building)) continue;
          const id = box.building.id;
          lengths.set(id, (lengths.get(id) ?? 0) + piece);
        }
      }
    }
  }
  return new Set([...lengths].filter(([, metres]) => metres >= minLength).map(([id]) => id));
}
