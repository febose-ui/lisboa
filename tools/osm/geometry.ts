import type { BoundsXZ, Vec2 } from "../../src/contracts/coordinates";

/** Planar polygon helpers used by the OSM normalizer. All units are metres. */

export const RING_EPSILON = 0.001;

export function ringArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a === undefined || b === undefined) continue;
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

export function ringPerimeter(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a === undefined || b === undefined) continue;
    sum += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return sum;
}

export function pointInRing(point: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a === undefined || b === undefined) continue;
    const crosses = a.z > point.z !== b.z > point.z;
    if (crosses && point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointInPolygon(
  point: Vec2,
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
): boolean {
  if (!pointInRing(point, outer)) return false;
  for (const hole of holes) {
    if (pointInRing(point, hole)) return false;
  }
  return true;
}

export function ringCentroid(points: readonly Vec2[]): Vec2 {
  let area = 0;
  let x = 0;
  let z = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a === undefined || b === undefined) continue;
    const cross = a.x * b.z - b.x * a.z;
    area += cross;
    x += (a.x + b.x) * cross;
    z += (a.z + b.z) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    let sx = 0;
    let sz = 0;
    for (const point of points) {
      sx += point.x;
      sz += point.z;
    }
    return points.length > 0 ? { x: sx / points.length, z: sz / points.length } : { x: 0, z: 0 };
  }
  return { x: x / (3 * area), z: z / (3 * area) };
}

function samePoint(a: Vec2, b: Vec2): boolean {
  return Math.abs(a.x - b.x) <= RING_EPSILON && Math.abs(a.z - b.z) <= RING_EPSILON;
}

/** Remove repeated consecutive vertices and a duplicated closing vertex. */
export function cleanRing(points: readonly Vec2[]): Vec2[] {
  const cleaned: Vec2[] = [];
  for (const point of points) {
    const previous = cleaned[cleaned.length - 1];
    if (previous === undefined || !samePoint(previous, point)) cleaned.push(point);
  }
  while (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (first !== undefined && last !== undefined && samePoint(first, last)) cleaned.pop();
    else break;
  }
  return cleaned;
}

/**
 * Stitch OSM way segments into closed rings by matching endpoints.
 *
 * OSM multipolygon members are unordered and may be reversed, so each match
 * tries both ends. Branches (more than two segments meeting at one node) are
 * resolved greedily, which matches how valid multipolygons are built in
 * practice. Open leftovers are dropped by the caller.
 */
export function assembleRings(segments: readonly (readonly Vec2[])[]): Vec2[][] {
  const key = (point: Vec2): string => `${point.x.toFixed(3)},${point.z.toFixed(3)}`;
  const rings: Vec2[][] = [];
  const open: Vec2[][] = [];
  for (const segment of segments) {
    const cleaned = cleanRing(segment);
    if (cleaned.length < 2) continue;
    const first = segment[0];
    const last = segment[segment.length - 1];
    const wasClosed =
      first !== undefined &&
      last !== undefined &&
      Math.abs(first.x - last.x) <= RING_EPSILON &&
      Math.abs(first.z - last.z) <= RING_EPSILON &&
      segment.length >= 4;
    if (wasClosed) {
      if (cleaned.length >= 3) rings.push(cleaned);
    } else {
      open.push(cleaned);
    }
  }
  const unused = new Set<number>(open.map((_, index) => index));

  while (unused.size > 0) {
    const seedIndex = unused.values().next().value;
    if (seedIndex === undefined) break;
    unused.delete(seedIndex);
    const seed = open[seedIndex];
    if (seed === undefined) continue;
    const ring: Vec2[] = [...seed];
    const startKey = key(seed[0] ?? { x: 0, z: 0 });
    let closed = false;
    let guard = open.length + 1;

    while (guard > 0) {
      guard -= 1;
      const last = ring[ring.length - 1];
      if (last === undefined) break;
      if (ring.length >= 4 && key(last) === startKey) {
        closed = true;
        break;
      }
      const lastKey = key(last);
      let matchIndex: number | undefined;
      let reversed = false;
      for (const index of unused) {
        const candidate = open[index];
        if (candidate === undefined) continue;
        if (key(candidate[0] ?? { x: 0, z: 0 }) === lastKey) {
          matchIndex = index;
          reversed = false;
          break;
        }
        const candidateEnd = candidate[candidate.length - 1];
        if (candidateEnd !== undefined && key(candidateEnd) === lastKey) {
          matchIndex = index;
          reversed = true;
          break;
        }
      }
      if (matchIndex === undefined) break;
      unused.delete(matchIndex);
      const candidate = open[matchIndex];
      if (candidate === undefined) break;
      const points = reversed ? [...candidate].reverse() : candidate;
      for (let i = 1; i < points.length; i += 1) {
        const point = points[i];
        if (point !== undefined) ring.push(point);
      }
    }

    if (closed) {
      const closedRing = cleanRing(ring);
      if (closedRing.length >= 3) rings.push(closedRing);
    }
  }
  return rings;
}

/** Clip a ring against an axis-aligned rectangle (Sutherland-Hodgman). */
export function clipRingToBounds(points: readonly Vec2[], bounds: BoundsXZ): Vec2[] {
  type Edge = (p: Vec2) => boolean;
  const inside: Edge[] = [
    (p) => p.x >= bounds.minX,
    (p) => p.x <= bounds.maxX,
    (p) => p.z >= bounds.minZ,
    (p) => p.z <= bounds.maxZ,
  ];
  const intersect = (a: Vec2, b: Vec2, edge: number): Vec2 => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    switch (edge) {
      case 0: {
        const t = (bounds.minX - a.x) / dx;
        return { x: bounds.minX, z: a.z + t * dz };
      }
      case 1: {
        const t = (bounds.maxX - a.x) / dx;
        return { x: bounds.maxX, z: a.z + t * dz };
      }
      case 2: {
        const t = (bounds.minZ - a.z) / dz;
        return { x: a.x + t * dx, z: bounds.minZ };
      }
      default: {
        const t = (bounds.maxZ - a.z) / dz;
        return { x: a.x + t * dx, z: bounds.maxZ };
      }
    }
  };

  let output: Vec2[] = [...points];
  for (let edge = 0; edge < 4; edge += 1) {
    const isInside = inside[edge];
    if (isInside === undefined) continue;
    const input = output;
    output = [];
    if (input.length === 0) break;
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      if (current === undefined || previous === undefined) continue;
      const currentInside = isInside(current);
      const previousInside = isInside(previous);
      if (currentInside) {
        if (!previousInside) output.push(intersect(previous, current, edge));
        output.push(current);
      } else if (previousInside) {
        output.push(intersect(previous, current, edge));
      }
    }
  }
  return cleanRing(output);
}

/** Assign inner rings to the smallest containing outer ring. */
export function assignHoles(
  outers: readonly Vec2[][],
  inners: readonly Vec2[][],
): { outer: Vec2[]; holes: Vec2[][] }[] {
  const result = outers.map((outer) => ({ outer, holes: [] as Vec2[][] }));
  for (const inner of inners) {
    const probe = inner[0];
    if (probe === undefined) continue;
    let best: { index: number; area: number } | undefined;
    for (let index = 0; index < outers.length; index += 1) {
      const outer = outers[index];
      if (outer === undefined) continue;
      if (!pointInRing(probe, outer)) continue;
      const area = Math.abs(ringArea(outer));
      if (best === undefined || area < best.area) best = { index, area };
    }
    if (best !== undefined) result[best.index]?.holes.push(inner);
  }
  return result;
}

/** Douglas-Peucker simplification for preview output only. */
export function simplifyLine(points: readonly Vec2[], tolerance: number): Vec2[] {
  if (points.length <= 2) return [...points];
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  if (firstPoint === undefined || lastPoint === undefined) return [...points];
  const sqTolerance = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const range = stack.pop();
    if (range === undefined) continue;
    const [first, last] = range;
    const a = points[first];
    const b = points[last];
    if (a === undefined || b === undefined) continue;
    let maxDistance = 0;
    let maxIndex = first;
    for (let i = first + 1; i < last; i += 1) {
      const point = points[i];
      if (point === undefined) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSq = dx * dx + dz * dz;
      let t = lengthSq > 0 ? ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSq : 0;
      t = Math.max(0, Math.min(1, t));
      const px = a.x + t * dx;
      const pz = a.z + t * dz;
      const distance = (point.x - px) ** 2 + (point.z - pz) ** 2;
      if (distance > maxDistance) {
        maxDistance = distance;
        maxIndex = i;
      }
    }
    if (maxDistance > sqTolerance) {
      keep[maxIndex] = 1;
      stack.push([first, maxIndex], [maxIndex, last]);
    }
  }

  const simplified: Vec2[] = [firstPoint];
  for (let i = 1; i < points.length - 1; i += 1) {
    if (keep[i] === 1) {
      const point = points[i];
      if (point !== undefined) simplified.push(point);
    }
  }
  simplified.push(lastPoint);
  return simplified;
}

/** Douglas-Peucker simplification for preview output only. */
export function simplifyRing(points: readonly Vec2[], tolerance: number): Vec2[] {
  if (points.length <= 4) return [...points];
  const closed = [...points, points[0] as Vec2];
  const simplified = simplifyLine(closed, tolerance);
  // simplifyLine keeps both copies of the closing point; drop the duplicate.
  simplified.pop();
  return simplified;
}
