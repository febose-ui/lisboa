import * as THREE from "three";
import type { BoundsXZ, PolygonFootprint, Vec2 } from "../../contracts";

/** Coordinates closer than this are treated as the same point. */
export const FOOTPRINT_EPSILON = 1e-6;
/** Footprints below one square millimetre are treated as degenerate. */
export const MIN_FOOTPRINT_AREA = 1e-6;

export interface NormalizedFootprint {
  /** Outer ring without a repeated closing point, wound to positive (x, z) area. */
  readonly outer: readonly Vec2[];
  /** Courtyard rings without repeated closing points, wound to negative (x, z) area. */
  readonly holes: readonly (readonly Vec2[])[];
  /** Net footprint area in square metres (outer minus holes). */
  readonly area: number;
  readonly outerArea: number;
  readonly holeArea: number;
}

export type FootprintRejectReason =
  | "non-finite"
  | "outer-too-short"
  | "zero-area"
  | "self-intersecting"
  | "hole-too-short"
  | "hole-zero-area"
  | "hole-outside"
  | "hole-too-large"
  | "hole-overlap";

export type FootprintValidation =
  | { readonly ok: true; readonly footprint: NormalizedFootprint }
  | { readonly ok: false; readonly reason: FootprintRejectReason; readonly detail: string };

export interface FootprintValidationOptions {
  /** Skip the O(n^2) self-intersection check above this ring length. */
  readonly maxSelfIntersectionVertices?: number;
}

export function samePoint(a: Vec2, b: Vec2, epsilon = FOOTPRINT_EPSILON): boolean {
  return Math.abs(a.x - b.x) <= epsilon && Math.abs(a.z - b.z) <= epsilon;
}

/**
 * Remove repeated closing points and consecutive duplicates. Keeps at least
 * two points so the caller can report a meaningful rejection reason.
 */
export function openRing(ring: readonly Vec2[], epsilon = FOOTPRINT_EPSILON): Vec2[] {
  const result: Vec2[] = [];
  for (const point of ring) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) {
      result.push({ x: point.x, z: point.z });
      continue;
    }
    const previous = result[result.length - 1];
    if (previous && samePoint(previous, point, epsilon)) continue;
    result.push({ x: point.x, z: point.z });
  }
  while (result.length > 1) {
    const first = result[0] as Vec2;
    const last = result[result.length - 1] as Vec2;
    if (!samePoint(first, last, epsilon)) break;
    result.pop();
  }
  return result;
}

/**
 * Shoelace area in the contract's x/z plane. Positive means clockwise on a map
 * with north up (east, south, west, north); walls use this convention for
 * outward normals.
 */
export function signedArea(ring: readonly Vec2[]): number {
  let area = 0;
  for (let index = 0; index < ring.length; index++) {
    const current = ring[index] as Vec2;
    const next = ring[(index + 1) % ring.length] as Vec2;
    area += current.x * next.z - next.x * current.z;
  }
  return area / 2;
}

export function ringArea(ring: readonly Vec2[]): number {
  return Math.abs(signedArea(ring));
}

export function reverseRing(ring: readonly Vec2[]): Vec2[] {
  return [...ring].reverse().map((point) => ({ x: point.x, z: point.z }));
}

function orientation(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function pointOnSegment(a: Vec2, b: Vec2, point: Vec2, epsilon = FOOTPRINT_EPSILON): boolean {
  if (Math.abs(orientation(a, b, point)) > epsilon) return false;
  return (
    point.x >= Math.min(a.x, b.x) - epsilon &&
    point.x <= Math.max(a.x, b.x) + epsilon &&
    point.z >= Math.min(a.z, b.z) - epsilon &&
    point.z <= Math.max(a.z, b.z) + epsilon
  );
}

export function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const abC = orientation(a, b, c);
  const abD = orientation(a, b, d);
  const cdA = orientation(c, d, a);
  const cdB = orientation(c, d, b);
  if (abC * abD < 0 && cdA * cdB < 0) return true;
  if (pointOnSegment(a, b, c)) return true;
  if (pointOnSegment(a, b, d)) return true;
  if (pointOnSegment(c, d, a)) return true;
  if (pointOnSegment(c, d, b)) return true;
  return false;
}

/** True when a ring crosses or pinches itself. Adjacent edges are ignored. */
export function ringSelfIntersects(ring: readonly Vec2[]): boolean {
  const count = ring.length;
  if (count < 4) return false;
  for (let i = 0; i < count; i++) {
    const a = ring[i] as Vec2;
    const b = ring[(i + 1) % count] as Vec2;
    for (let j = i + 1; j < count; j++) {
      if (j === i || j === (i + 1) % count || i === (j + 1) % count) continue;
      const c = ring[j] as Vec2;
      const d = ring[(j + 1) % count] as Vec2;
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

/** Even-odd point-in-ring test, boundary points count as inside. */
export function pointInRing(point: Vec2, ring: readonly Vec2[]): boolean {
  const count = ring.length;
  if (count < 3) return false;
  for (let index = 0; index < count; index++) {
    const a = ring[index] as Vec2;
    const b = ring[(index + 1) % count] as Vec2;
    if (pointOnSegment(a, b, point)) return true;
  }
  let inside = false;
  for (let index = 0, previous = count - 1; index < count; previous = index++) {
    const a = ring[index] as Vec2;
    const b = ring[previous] as Vec2;
    const straddles = a.z > point.z !== b.z > point.z;
    if (!straddles) continue;
    const x = ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
    if (point.x < x) inside = !inside;
  }
  return inside;
}

export function ringsIntersect(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i] as Vec2;
    const a1 = a[(i + 1) % a.length] as Vec2;
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j] as Vec2;
      const b1 = b[(j + 1) % b.length] as Vec2;
      if (segmentsIntersect(a0, a1, b0, b1)) return true;
    }
  }
  return false;
}

/**
 * Validate and orient a footprint for extrusion. Rejects malformed rings,
 * collinear and bow-tie outlines, misplaced courtyards and overlapping holes.
 */
export function validateFootprint(
  footprint: PolygonFootprint,
  options: FootprintValidationOptions = {},
): FootprintValidation {
  const rawOuter = footprint.outer;
  if (rawOuter.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.z))) {
    return {
      ok: false,
      reason: "non-finite",
      detail: "outer ring contains a non-finite coordinate",
    };
  }
  let outer = openRing(rawOuter);
  if (outer.length < 3) {
    return {
      ok: false,
      reason: "outer-too-short",
      detail: `outer ring has ${outer.length} distinct points`,
    };
  }

  const maxSelfIntersectionVertices = options.maxSelfIntersectionVertices ?? 512;
  if (outer.length <= maxSelfIntersectionVertices && ringSelfIntersects(outer)) {
    return { ok: false, reason: "self-intersecting", detail: "outer ring crosses itself" };
  }
  if (ringArea(outer) <= MIN_FOOTPRINT_AREA) {
    return { ok: false, reason: "zero-area", detail: "outer ring encloses no usable area" };
  }
  if (signedArea(outer) < 0) outer = reverseRing(outer);

  const holes: Vec2[][] = [];
  for (const rawHole of footprint.holes) {
    const hole = openRing(rawHole);
    if (hole.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.z))) {
      return {
        ok: false,
        reason: "non-finite",
        detail: "hole ring contains a non-finite coordinate",
      };
    }
    if (hole.length < 3) {
      return {
        ok: false,
        reason: "hole-too-short",
        detail: `hole has ${hole.length} distinct points`,
      };
    }
    if (ringArea(hole) <= MIN_FOOTPRINT_AREA) {
      return { ok: false, reason: "hole-zero-area", detail: "hole encloses no usable area" };
    }
    if (ringArea(hole) >= ringArea(outer) - MIN_FOOTPRINT_AREA) {
      return { ok: false, reason: "hole-too-large", detail: "hole is as large as the outer ring" };
    }
    if (ringsIntersect(hole, outer) || !hole.every((point) => pointInRing(point, outer))) {
      return {
        ok: false,
        reason: "hole-outside",
        detail: "hole is not fully inside the outer ring",
      };
    }
    for (const other of holes) {
      if (ringsIntersect(hole, other) || pointInRing(hole[0] as Vec2, other)) {
        return { ok: false, reason: "hole-overlap", detail: "courtyard rings overlap" };
      }
    }
    holes.push(signedArea(hole) > 0 ? reverseRing(hole) : hole);
  }

  const outerArea = ringArea(outer);
  let holeArea = 0;
  for (const hole of holes) holeArea += ringArea(hole);

  return {
    ok: true,
    footprint: {
      outer,
      holes,
      area: Math.max(0, outerArea - holeArea),
      outerArea,
      holeArea,
    },
  };
}

/**
 * Splits a ring that was clipped to a tile rectangle with Sutherland–Hodgman
 * into simple rings. Clipping a concave footprint leaves zero-width edges that
 * run back and forth along the tile edge, so the ring overlaps itself and would
 * be rejected; the building then vanished while its footprint stayed in the
 * placement data. The edges that lie on the tile boundary are dropped and the
 * remaining chains are reconnected along the rectangle in the ring's winding
 * direction. Rings with no edge on the boundary are returned unchanged.
 */
export function splitClippedRing(
  ring: readonly Vec2[],
  bounds: BoundsXZ,
  epsilon = 0.02,
): Vec2[][] {
  const points = openRing(ring);
  const count = points.length;
  if (count < 3) return [points];
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxZ - bounds.minZ;
  const perimeter = 2 * (width + height);
  const side = (p: Vec2) => {
    if (Math.abs(p.z - bounds.minZ) <= epsilon) return 0;
    if (Math.abs(p.x - bounds.maxX) <= epsilon) return 1;
    if (Math.abs(p.z - bounds.maxZ) <= epsilon) return 2;
    if (Math.abs(p.x - bounds.minX) <= epsilon) return 3;
    return -1;
  };
  const onLine = (a: Vec2, b: Vec2) =>
    (Math.abs(a.z - bounds.minZ) <= epsilon && Math.abs(b.z - bounds.minZ) <= epsilon) ||
    (Math.abs(a.z - bounds.maxZ) <= epsilon && Math.abs(b.z - bounds.maxZ) <= epsilon) ||
    (Math.abs(a.x - bounds.minX) <= epsilon && Math.abs(b.x - bounds.minX) <= epsilon) ||
    (Math.abs(a.x - bounds.maxX) <= epsilon && Math.abs(b.x - bounds.maxX) <= epsilon);
  /** Distance along the rectangle: south edge west→east, east edge, north edge, west edge. */
  const along = (p: Vec2) => {
    const s = side(p);
    if (s === 0) return p.x - bounds.minX;
    if (s === 1) return width + (p.z - bounds.minZ);
    if (s === 2) return width + height + (bounds.maxX - p.x);
    return 2 * width + height + (bounds.maxZ - p.z);
  };
  const seam = points.map((p, i) => onLine(p, points[(i + 1) % count] as Vec2));
  if (!seam.some(Boolean)) return [points];
  if (seam.every(Boolean)) return [];

  // Chains run between seam edges: from the end of one to the start of the next.
  const chains: Vec2[][] = [];
  for (let i = 0; i < count; i++) {
    if (!seam[(i - 1 + count) % count] || seam[i]) continue;
    const chain: Vec2[] = [points[i] as Vec2];
    let j = i;
    while (!seam[j]) {
      j = (j + 1) % count;
      chain.push(points[j] as Vec2);
      if (j === i) break;
    }
    chains.push(chain);
  }
  if (chains.length === 0) return [points];
  for (const chain of chains) {
    if (side(chain[0] as Vec2) < 0 || side(chain[chain.length - 1] as Vec2) < 0) return [points];
  }
  const rectangleArea = signedArea([
    { x: bounds.minX, z: bounds.minZ },
    { x: bounds.maxX, z: bounds.minZ },
    { x: bounds.maxX, z: bounds.maxZ },
    { x: bounds.minX, z: bounds.maxZ },
  ]);
  const direction = Math.sign(signedArea(points)) === Math.sign(rectangleArea) ? 1 : -1;
  const corners = [0, width, width + height, 2 * width + height];
  const cornerPoint = (t: number): Vec2 =>
    t === 0
      ? { x: bounds.minX, z: bounds.minZ }
      : t === width
        ? { x: bounds.maxX, z: bounds.minZ }
        : t === width + height
          ? { x: bounds.maxX, z: bounds.maxZ }
          : { x: bounds.minX, z: bounds.maxZ };
  const forward = (from: number, to: number) => {
    const d = ((to - from) * direction) % perimeter;
    return d < 0 ? d + perimeter : d;
  };
  const next = chains.map((chain) => {
    const end = along(chain[chain.length - 1] as Vec2);
    let best = -1;
    let bestDistance = Infinity;
    chains.forEach((candidate, index) => {
      const d = forward(end, along(candidate[0] as Vec2));
      if (d < bestDistance) {
        bestDistance = d;
        best = index;
      }
    });
    const passed = corners
      .filter((t) => {
        const d = forward(end, t);
        return d > epsilon && d < bestDistance - epsilon;
      })
      .sort((a, b) => forward(end, a) - forward(end, b))
      .map(cornerPoint);
    return { index: best, corners: passed };
  });
  const used = new Set<number>();
  const result: Vec2[][] = [];
  for (let first = 0; first < chains.length; first++) {
    if (used.has(first)) continue;
    const loop: Vec2[] = [];
    let current = first;
    while (!used.has(current)) {
      used.add(current);
      loop.push(...(chains[current] as Vec2[]), ...next[current]!.corners);
      current = next[current]!.index;
    }
    const cleaned = openRing(loop, 1e-4);
    if (cleaned.length >= 3 && ringArea(cleaned) > 0.5) result.push(cleaned);
  }
  return result;
}

/** Area-weighted centroid of the outer ring, with an average fallback. */
export function footprintCentroid(footprint: PolygonFootprint): Vec2 {
  const ring = openRing(footprint.outer);
  if (ring.length === 0) return { x: 0, z: 0 };
  let twiceArea = 0;
  let cx = 0;
  let cz = 0;
  for (let index = 0; index < ring.length; index++) {
    const current = ring[index] as Vec2;
    const next = ring[(index + 1) % ring.length] as Vec2;
    const cross = current.x * next.z - next.x * current.z;
    twiceArea += cross;
    cx += (current.x + next.x) * cross;
    cz += (current.z + next.z) * cross;
  }
  if (Math.abs(twiceArea) < FOOTPRINT_EPSILON) {
    let sx = 0;
    let sz = 0;
    for (const point of ring) {
      sx += point.x;
      sz += point.z;
    }
    return { x: sx / ring.length, z: sz / ring.length };
  }
  return { x: cx / (3 * twiceArea), z: cz / (3 * twiceArea) };
}

export interface FootprintTriangle {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly c: Vec2;
}

/**
 * Triangulate an outer ring with optional courtyards. Triangles are returned
 * wound so their normal points up (+Y). Input rings may be closed or open.
 */
export function triangulateFootprint(
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
): FootprintTriangle[] {
  const contour = openRing(outer).map((point) => new THREE.Vector2(point.x, point.z));
  if (contour.length < 3) return [];
  const holeContours = holes.map((hole) =>
    openRing(hole)
      .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.z))
      .map((point) => new THREE.Vector2(point.x, point.z)),
  );
  const usableHoles = holeContours.filter((hole) => hole.length >= 3);
  const faces = THREE.ShapeUtils.triangulateShape(contour, usableHoles);
  const points: Vec2[] = [
    ...openRing(outer),
    ...usableHoles.flatMap((hole) => hole.map((point) => ({ x: point.x, z: point.y }))),
  ];

  const triangles: FootprintTriangle[] = [];
  for (const face of faces) {
    const a = points[face[0] as number];
    const b = points[face[1] as number];
    const c = points[face[2] as number];
    if (!a || !b || !c) continue;
    const upward = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (Math.abs(upward) < 1e-12) continue;
    triangles.push(upward >= 0 ? { a, b, c } : { a, b: c, c: b });
  }
  return triangles;
}

/** Sample points used to find the lowest ground under a footprint. */
export function footprintSamplePoints(footprint: PolygonFootprint, maxEdgeStep = 12): Vec2[] {
  const points: Vec2[] = [];
  const add = (point: Vec2) => points.push({ x: point.x, z: point.z });
  const rings = [footprint.outer, ...footprint.holes];
  for (const rawRing of rings) {
    const ring = openRing(rawRing);
    for (let index = 0; index < ring.length; index++) {
      const a = ring[index] as Vec2;
      const b = ring[(index + 1) % ring.length] as Vec2;
      add(a);
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.floor(length / Math.max(1, maxEdgeStep));
      for (let step = 1; step <= steps; step++) {
        const t = step / (steps + 1);
        add({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    }
  }
  add(footprintCentroid(footprint));
  return points;
}
