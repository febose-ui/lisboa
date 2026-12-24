import type { Vec3 } from "../../contracts";

export interface CenterlineSample {
  readonly x: number;
  readonly z: number;
  /** Distance from the first point along the polyline. */
  readonly distance: number;
  /** Normalized distance in [0, 1]. */
  readonly t: number;
  readonly tangentX: number;
  readonly tangentZ: number;
  /** Left-hand normal in the XZ plane. */
  readonly normalX: number;
  readonly normalZ: number;
}

export interface PathPoint extends CenterlineSample {
  readonly y: number;
}

export interface Path {
  readonly length: number;
  /** Position and tangent at a distance along the polyline. */
  at(distance: number): PathPoint;
}

function clean(points: readonly Vec3[]): Vec3[] {
  const result: Vec3[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) continue;
    const previous = result[result.length - 1];
    if (previous && Math.hypot(point.x - previous.x, point.z - previous.z) < 1e-6) {
      // Keep the last elevation but drop a duplicate position.
      result[result.length - 1] = { x: point.x, y: point.y, z: point.z };
      continue;
    }
    result.push({ x: point.x, y: point.y, z: point.z });
  }
  return result;
}

function tangentsAt(points: readonly Vec3[]): { x: number; z: number }[] {
  const tangents: { x: number; z: number }[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    if (!current) continue;
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    if (!previous || !next) continue;
    let dx = next.x - previous.x;
    let dz = next.z - previous.z;
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) {
      const neighbour = index === 0 ? next : previous;
      dx = neighbour.x - current.x;
      dz = neighbour.z - current.z;
      const fallbackLength = Math.hypot(dx, dz);
      tangents.push(
        fallbackLength > 1e-9 ? { x: dx / fallbackLength, z: dz / fallbackLength } : { x: 0, z: 1 },
      );
      continue;
    }
    tangents.push({ x: dx / length, z: dz / length });
  }
  return tangents;
}

function makeSample(
  point: Vec3,
  distance: number,
  total: number,
  tangent: { x: number; z: number },
): CenterlineSample {
  const t = total > 0 ? distance / total : 0;
  return {
    x: point.x,
    z: point.z,
    distance,
    t,
    tangentX: tangent.x,
    tangentZ: tangent.z,
    normalX: -tangent.z,
    normalZ: tangent.x,
  };
}

/**
 * Resamples a polyline at a maximum spacing while preserving its vertices. The
 * tangent at each sample is smoothed with its neighbours, which keeps the ribbon
 * continuous through corners instead of leaving wedge-shaped gaps.
 */
export function sampleCenterline(points: readonly Vec3[], step: number): CenterlineSample[] {
  const cleaned = clean(points);
  if (cleaned.length === 0) return [];
  const spacing = Math.max(0.5, step);
  const raw: Vec3[] = [];
  const distances: number[] = [];
  let distance = 0;
  raw.push(cleaned[0]!);
  distances.push(0);
  for (let index = 0; index < cleaned.length - 1; index += 1) {
    const from = cleaned[index];
    const to = cleaned[index + 1];
    if (!from || !to) continue;
    const segmentLength = Math.hypot(to.x - from.x, to.z - from.z);
    if (segmentLength < 1e-6) continue;
    const steps = Math.max(1, Math.ceil(segmentLength / spacing));
    for (let part = 1; part <= steps; part += 1) {
      const t = part / steps;
      raw.push({
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
        z: from.z + (to.z - from.z) * t,
      });
      distances.push(distance + segmentLength * t);
    }
    distance += segmentLength;
  }
  const total = distances[distances.length - 1] ?? 0;
  const tangents = tangentsAt(raw);
  return raw.map((point, index) =>
    makeSample(point, distances[index] ?? 0, total, tangents[index] ?? { x: 0, z: 1 }),
  );
}

/**
 * Arc-length lookup used for deck profiles and marking placement. Distances are
 * clamped, so callers can place a stop line at "four metres from the node" without
 * special-casing short edges.
 */
export function createPath(points: readonly Vec3[]): Path {
  const cleaned = clean(points);
  if (cleaned.length === 0) {
    return {
      length: 0,
      at: () => ({
        x: 0,
        y: 0,
        z: 0,
        distance: 0,
        t: 0,
        tangentX: 0,
        tangentZ: 1,
        normalX: -1,
        normalZ: 0,
      }),
    };
  }
  const cumulative: number[] = [0];
  for (let index = 1; index < cleaned.length; index += 1) {
    const previous = cleaned[index - 1];
    const current = cleaned[index];
    if (!previous || !current) continue;
    cumulative.push(
      (cumulative[index - 1] ?? 0) + Math.hypot(current.x - previous.x, current.z - previous.z),
    );
  }
  const total = cumulative[cumulative.length - 1] ?? 0;
  const tangents = tangentsAt(cleaned);

  const at = (distance: number): PathPoint => {
    const clamped = Math.min(Math.max(distance, 0), total);
    let segment = 0;
    while (segment < cumulative.length - 2 && (cumulative[segment + 1] ?? 0) < clamped) {
      segment += 1;
    }
    const from = cleaned[segment] ?? cleaned[0]!;
    const to = cleaned[segment + 1] ?? from;
    const fromDistance = cumulative[segment] ?? 0;
    const toDistance = cumulative[segment + 1] ?? fromDistance;
    const span = toDistance - fromDistance;
    const fraction = span > 1e-9 ? (clamped - fromDistance) / span : 0;
    const tangent = tangents[segment] ?? { x: 0, z: 1 };
    return {
      x: from.x + (to.x - from.x) * fraction,
      y: from.y + (to.y - from.y) * fraction,
      z: from.z + (to.z - from.z) * fraction,
      distance: clamped,
      t: total > 0 ? clamped / total : 0,
      tangentX: tangent.x,
      tangentZ: tangent.z,
      normalX: -tangent.z,
      normalZ: tangent.x,
    };
  };

  return { length: total, at };
}

export function offsetPoint(
  point: { readonly x: number; readonly z: number },
  normalX: number,
  normalZ: number,
  offset: number,
): { x: number; z: number } {
  return { x: point.x + normalX * offset, z: point.z + normalZ * offset };
}
