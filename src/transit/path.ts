import type { GeoLine, Vec3 } from "../contracts";

export interface TransitPathSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Distance along the path, clamped to the path length by `at`. */
  readonly distance: number;
  /** Normalized distance in [0, 1]. */
  readonly t: number;
  readonly tangentX: number;
  readonly tangentZ: number;
  /** Left-hand normal in the XZ plane. */
  readonly normalX: number;
  readonly normalZ: number;
}

export interface TransitPathNearest {
  readonly distance: number;
  readonly distanceTo: number;
  readonly point: TransitPathSample;
}

export interface TransitPath {
  readonly length: number;
  readonly points: readonly Vec3[];
  at(distance: number): TransitPathSample;
  /** Closest point on the centreline, used by follower recovery. */
  nearest(position: { readonly x: number; readonly z: number }): TransitPathNearest;
}

function clean(points: readonly Vec3[]): Vec3[] {
  const cleaned: Vec3[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) {
      continue;
    }
    const previous = cleaned[cleaned.length - 1];
    if (previous && Math.hypot(point.x - previous.x, point.z - previous.z) < 1e-6) {
      cleaned[cleaned.length - 1] = { x: point.x, y: point.y, z: point.z };
      continue;
    }
    cleaned.push({ x: point.x, y: point.y, z: point.z });
  }
  return cleaned;
}

function tangentsAt(points: readonly Vec3[]): { x: number; z: number }[] {
  const tangents: { x: number; z: number }[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const current = points[index];
    if (!previous || !next || !current) continue;
    let dx = next.x - previous.x;
    let dz = next.z - previous.z;
    let length = Math.hypot(dx, dz);
    if (length < 1e-9) {
      const neighbour = index === points.length - 1 ? previous : next;
      dx = neighbour.x - current.x;
      dz = neighbour.z - current.z;
      length = Math.hypot(dx, dz);
    }
    tangents.push(length > 1e-9 ? { x: dx / length, z: dz / length } : { x: 0, z: 1 });
  }
  return tangents;
}

/**
 * Arc-length path for a transit alignment. Points keep their contract elevation;
 * distance lookup clamps rather than wrapping, so the route follower owns loop
 * and shuttle direction semantics.
 */
export function createTransitPath(points: readonly Vec3[]): TransitPath {
  const cleaned = clean(points);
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

  const at = (distance: number): TransitPathSample => {
    if (cleaned.length === 0) {
      return {
        x: 0,
        y: 0,
        z: 0,
        distance: 0,
        t: 0,
        tangentX: 0,
        tangentZ: 1,
        normalX: -1,
        normalZ: 0,
      };
    }
    const clamped = Math.min(Math.max(Number.isFinite(distance) ? distance : 0, 0), total);
    let segment = 0;
    while (segment < cumulative.length - 2 && (cumulative[segment + 1] ?? 0) < clamped) {
      segment += 1;
    }
    const from = cleaned[segment] ?? cleaned[0];
    const to = cleaned[segment + 1] ?? from;
    if (!from || !to) {
      return {
        x: from?.x ?? 0,
        y: from?.y ?? 0,
        z: from?.z ?? 0,
        distance: clamped,
        t: total > 0 ? clamped / total : 0,
        tangentX: 0,
        tangentZ: 1,
        normalX: -1,
        normalZ: 0,
      };
    }
    const fromDistance = cumulative[segment] ?? 0;
    const toDistance = cumulative[segment + 1] ?? fromDistance;
    const span = toDistance - fromDistance;
    const ratio = span > 1e-9 ? (clamped - fromDistance) / span : 0;
    const tangent = tangents[segment] ?? { x: 0, z: 1 };
    return {
      x: from.x + (to.x - from.x) * ratio,
      y: from.y + (to.y - from.y) * ratio,
      z: from.z + (to.z - from.z) * ratio,
      distance: clamped,
      t: total > 0 ? clamped / total : 0,
      tangentX: tangent.x,
      tangentZ: tangent.z,
      normalX: -tangent.z,
      normalZ: tangent.x,
    };
  };

  return {
    length: total,
    points: cleaned,
    at,
    nearest(position) {
      if (cleaned.length === 0) {
        return { distance: 0, distanceTo: Number.POSITIVE_INFINITY, point: at(0) };
      }
      if (cleaned.length === 1) {
        const only = cleaned[0];
        const distanceTo = only
          ? Math.hypot(only.x - position.x, only.z - position.z)
          : Number.POSITIVE_INFINITY;
        return { distance: 0, distanceTo, point: at(0) };
      }
      let bestDistance = 0;
      let bestDistanceTo = Number.POSITIVE_INFINITY;
      for (let index = 0; index < cleaned.length - 1; index += 1) {
        const from = cleaned[index];
        const to = cleaned[index + 1];
        if (!from || !to) continue;
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const lengthSquared = dx * dx + dz * dz;
        if (lengthSquared < 1e-9) continue;
        const raw = ((position.x - from.x) * dx + (position.z - from.z) * dz) / lengthSquared;
        const ratio = Math.min(Math.max(raw, 0), 1);
        const x = from.x + dx * ratio;
        const z = from.z + dz * ratio;
        const distanceTo = Math.hypot(position.x - x, position.z - z);
        if (distanceTo < bestDistanceTo) {
          bestDistanceTo = distanceTo;
          bestDistance = (cumulative[index] ?? 0) + Math.sqrt(lengthSquared) * ratio;
        }
      }
      return { distance: bestDistance, distanceTo: bestDistanceTo, point: at(bestDistance) };
    },
  };
}

export interface GeoLineProjectionOptions {
  /** Ground/elevation sampler; the lead supplies a terrain or serialized deck height. */
  readonly elevation?: (x: number, z: number) => number;
  readonly defaultY?: number;
}

/**
 * Converts the injected contract `GeoLine` (XZ only) into transit path points.
 * Real OSM alignments never enter this worker directly: the lead projects the
 * relation and passes the `GeoLine` plus the agreed elevation source.
 */
export function pointsFromGeoLine(line: GeoLine, options: GeoLineProjectionOptions = {}): Vec3[] {
  const defaultY = options.defaultY ?? 0;
  return line.points.map((point) => ({
    x: point.x,
    y: options.elevation ? options.elevation(point.x, point.z) : defaultY,
    z: point.z,
  }));
}
