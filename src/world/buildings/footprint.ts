import * as THREE from "three";
import type { PolygonFootprint, Vec2 } from "../../contracts";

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

/** Points closer than this are welded while repairing a footprint. */
const REPAIR_GRID = 1e-3;
/** Slivers left by a repair are dropped below this area, in square metres. */
const REPAIR_MIN_AREA = 0.5;

/**
 * Rebuild an outline that validation refuses into simple polygons covering the
 * same ground. Splits every edge where it meets another, drops edges walked
 * both ways, then traces what is left. That opens courtyards cut by a tile
 * edge, separates outlines that touch themselves and untwists bow-ties.
 * Returns nothing when there is no usable area or the outline is too large.
 */
export function repairFootprint(
  footprint: PolygonFootprint,
  maxVertices = 512,
): PolygonFootprint[] {
  const nodes: Vec2[] = [];
  const nodeIds = new Map<string, number>();
  const nodeAt = (point: Vec2): number => {
    const key = `${Math.round(point.x / REPAIR_GRID)},${Math.round(point.z / REPAIR_GRID)}`;
    let id = nodeIds.get(key);
    if (id === undefined) {
      id = nodes.length;
      nodeIds.set(key, id);
      nodes.push({ x: point.x, z: point.z });
    }
    return id;
  };

  const edges: [number, number][] = [];
  const addRing = (raw: readonly Vec2[], positive: boolean) => {
    if (raw.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.z))) return;
    let ring = openRing(raw, REPAIR_GRID);
    if (ring.length < 3) return;
    if (signedArea(ring) > 0 !== positive) ring = reverseRing(ring);
    const ids = ring.map(nodeAt);
    ids.forEach((id, index) => {
      const next = ids[(index + 1) % ids.length] as number;
      if (id !== next) edges.push([id, next]);
    });
  };
  addRing(footprint.outer, true);
  for (const hole of footprint.holes) addRing(hole, false);
  if (edges.length < 3 || edges.length > maxVertices) return [];

  const cuts: Map<number, number>[] = edges.map(
    ([from, to]) =>
      new Map([
        [from, 0],
        [to, 1],
      ]),
  );
  const cutAt = (index: number, id: number) => {
    const [from, to] = edges[index] as [number, number];
    const a = nodes[from] as Vec2;
    const b = nodes[to] as Vec2;
    const point = nodes[id] as Vec2;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz);
    if (t <= 0 || t >= 1) return;
    if (Math.hypot(a.x + dx * t - point.x, a.z + dz * t - point.z) > REPAIR_GRID * 2) return;
    if (!cuts[index]?.has(id)) cuts[index]?.set(id, t);
  };
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const [a, b] = edges[i] as [number, number];
      const [c, d] = edges[j] as [number, number];
      const [pa, pb, pc, pd] = [nodes[a], nodes[b], nodes[c], nodes[d]] as [Vec2, Vec2, Vec2, Vec2];
      const abC = orientation(pa, pb, pc);
      const abD = orientation(pa, pb, pd);
      const cdA = orientation(pc, pd, pa);
      const cdB = orientation(pc, pd, pb);
      if (abC * abD < 0 && cdA * cdB < 0) {
        const t = cdA / (cdA - cdB);
        const id = nodeAt({ x: pa.x + (pb.x - pa.x) * t, z: pa.z + (pb.z - pa.z) * t });
        cutAt(i, id);
        cutAt(j, id);
      }
      cutAt(i, c);
      cutAt(i, d);
      cutAt(j, a);
      cutAt(j, b);
    }
  }

  // Net direction of every piece: a wall walked both ways encloses nothing.
  const net = new Map<string, [number, number, number]>();
  for (const cut of cuts) {
    const order = [...cut].sort((left, right) => left[1] - right[1]).map(([id]) => id);
    for (let index = 1; index < order.length; index++) {
      const from = order[index - 1] as number;
      const to = order[index] as number;
      const [low, high] = from < to ? [from, to] : [to, from];
      const piece = net.get(`${low},${high}`) ?? [low, high, 0];
      piece[2] += from < to ? 1 : -1;
      net.set(`${low},${high}`, piece);
    }
  }
  const leaving = new Map<number, number[]>();
  for (const [low, high, direction] of net.values()) {
    if (direction === 0) continue;
    const [from, to] = direction > 0 ? [low, high] : [high, low];
    leaving.set(from, [...(leaving.get(from) ?? []), to]);
  }

  const loops: Vec2[][] = [];
  for (const start of leaving.keys()) {
    while ((leaving.get(start)?.length ?? 0) > 0) {
      const path = [start];
      let previous = -1;
      let current = start;
      while (true) {
        const options = leaving.get(current);
        if (!options || options.length === 0) break;
        let pick = 0;
        if (options.length > 1 && previous >= 0) {
          const here = nodes[current] as Vec2;
          const behind = nodes[previous] as Vec2;
          const back = Math.atan2(behind.z - here.z, behind.x - here.x);
          let sharpest = Number.POSITIVE_INFINITY;
          options.forEach((option, index) => {
            const ahead = nodes[option] as Vec2;
            let turn = back - Math.atan2(ahead.z - here.z, ahead.x - here.x);
            while (turn <= 1e-9) turn += Math.PI * 2;
            if (turn < sharpest) {
              sharpest = turn;
              pick = index;
            }
          });
        }
        const next = options.splice(pick, 1)[0] as number;
        previous = current;
        current = next;
        // Close a loop as soon as the path meets itself, so every loop is simple.
        const seen = path.indexOf(current);
        if (seen >= 0) {
          loops.push(path.splice(seen).map((id) => nodes[id] as Vec2));
          if (path.length === 0) break;
          previous = path[path.length - 1] as number;
        }
        path.push(current);
      }
    }
  }

  const solids: { outer: Vec2[]; holes: Vec2[][]; area: number }[] = [];
  const courtyards: Vec2[][] = [];
  for (const loop of loops) {
    if (loop.length < 3 || ringArea(loop) < REPAIR_MIN_AREA) continue;
    if (signedArea(loop) > 0) solids.push({ outer: loop, holes: [], area: ringArea(loop) });
    else courtyards.push(loop);
  }
  for (const courtyard of courtyards) {
    const inside = solids
      .filter(
        (solid) =>
          solid.area > ringArea(courtyard) &&
          courtyard.every((point) => pointInRing(point, solid.outer)),
      )
      .sort((left, right) => left.area - right.area)[0];
    if (inside) inside.holes.push(courtyard);
    else if (courtyard.every((point) => pointInRing(point, footprint.outer))) {
      // The far half of a bow-tie winds the other way but is still building.
      const outer = reverseRing(courtyard);
      solids.push({ outer, holes: [], area: ringArea(outer) });
    }
  }
  return solids.map(({ outer, holes }) => ({ outer, holes }));
}

/**
 * Normalize a cut building's whole outline. An invalid outline is repaired
 * only when that yields a single piece, so no part of the building is dropped.
 */
export function normalizeCutFootprint(
  footprint: PolygonFootprint,
): NormalizedFootprint | undefined {
  const validation = validateFootprint(footprint);
  if (validation.ok) return validation.footprint;
  const parts = repairFootprint(footprint);
  if (parts.length !== 1) return undefined;
  const repaired = validateFootprint(parts[0]!);
  return repaired.ok ? repaired.footprint : undefined;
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
