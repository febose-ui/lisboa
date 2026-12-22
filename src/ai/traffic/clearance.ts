import type { RoadEdge, Vec2 } from "../../contracts";

/** Clearance is not looked for beyond this, in metres. */
export const CLEAR_METRES = 8;

export interface WallIndex {
  /** Distance from the centreline of a street to the nearest wall, at most `CLEAR_METRES`. */
  clearance(edge: RoadEdge): number;
}

function pointToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = dx * dx + dz * dz;
  const t = length ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

function cross(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

export function segmentDistance(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(
    pointToSegment(a, c, d),
    pointToSegment(b, c, d),
    pointToSegment(c, a, b),
    pointToSegment(d, a, b),
  );
}

/** Indexes building outlines so that streets can be checked against them. */
export function createWallIndex(outlines: Iterable<readonly Vec2[]>): WallIndex {
  const boxes: { ring: readonly Vec2[]; x0: number; x1: number; z0: number; z1: number }[] = [];
  for (const ring of outlines) {
    if (ring.length < 2) continue;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { x, z } of ring) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    boxes.push({ ring, x0, x1, z0, z1 });
  }
  return {
    clearance(edge) {
      let nearest = CLEAR_METRES;
      for (let i = 1; i < edge.points.length; i++) {
        const a = edge.points[i - 1]!;
        const b = edge.points[i]!;
        for (const { ring, x0, x1, z0, z1 } of boxes) {
          if (
            Math.max(a.x, b.x) + nearest < x0 ||
            Math.min(a.x, b.x) - nearest > x1 ||
            Math.max(a.z, b.z) + nearest < z0 ||
            Math.min(a.z, b.z) - nearest > z1
          )
            continue;
          for (let k = 0; k < ring.length; k++)
            nearest = Math.min(
              nearest,
              segmentDistance(a, b, ring[k]!, ring[(k + 1) % ring.length]!),
            );
        }
      }
      return nearest;
    },
  };
}
