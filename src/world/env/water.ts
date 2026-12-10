import * as THREE from "three";
import type { BoundsXZ, ChunkId, GeoArea, Vec2, WorldChunk } from "../../contracts";

/**
 * Tagus water geometry from `WorldChunk.water`.
 *
 * W02 clips every water feature to its 250 m tile. Two neighbouring tiles
 * therefore own two halves of one river. To keep the halves welded:
 *
 * - every polygon is snapped to one global lattice before triangulation;
 * - coordinates that sit on a tile edge are locked to the exact edge value;
 * - tile edges are subdivided on a global metre lattice, so both neighbours
 *   emit the identical sequence of boundary vertices where they meet.
 *
 * The surface is a horizontal plane at a single world water level, so wave
 * detail lives in the fragment shader and never moves a seam vertex.
 */

export const WATER_LEVEL = 0.35;
/** Metres between generated vertices along a tile edge. Divides 250 m exactly. */
export const WATER_SEAM_STEP = 6.25;
/** Global quantisation of water plan coordinates. Divides 250 m exactly. */
export const WATER_GRID = 0.125;

export type WaterKind = "river" | "harbour" | "pond";

export interface WaterGeometryOptions {
  /** Global water surface height in metres. Must be equal for every chunk. */
  readonly waterLevel?: number;
  /** Plan-coordinate quantisation in metres. Divides 250 m. */
  readonly grid?: number;
  /** Spacing of inserted tile-edge vertices in metres. Divides 250 m. */
  readonly seamStep?: number;
}

export interface WaterGeometryStats {
  readonly chunkId: ChunkId;
  readonly areas: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly seamVertices: number;
  readonly drawnVertices: number;
  readonly drawCalls: number;
  readonly estimatedBytes: number;
  readonly waterLevel: number;
  readonly buildMs: number;
}

export interface ChunkWaterGeometry {
  readonly geometry: THREE.BufferGeometry;
  readonly stats: WaterGeometryStats;
  readonly warnings: readonly string[];
}

export interface WaterGroupResult {
  readonly group: THREE.Group;
  readonly stats: readonly WaterGeometryStats[];
  readonly totals: {
    readonly chunks: number;
    readonly areas: number;
    readonly vertices: number;
    readonly triangles: number;
    readonly drawCalls: number;
    readonly buildMs: number;
  };
}

const RING_EPSILON = 1e-6;
const PLAN_EPSILON = 1e-9;

function finitePoint(point: Vec2 | undefined): point is Vec2 {
  return point !== undefined && Number.isFinite(point.x) && Number.isFinite(point.z);
}

/** Drop a repeated closing point and any duplicate neighbours. */
export function openRing(ring: readonly Vec2[]): Vec2[] {
  const points: Vec2[] = [];
  for (const point of ring) {
    if (!finitePoint(point)) continue;
    const previous = points[points.length - 1];
    if (previous && Math.hypot(point.x - previous.x, point.z - previous.z) <= RING_EPSILON)
      continue;
    points.push({ x: point.x, z: point.z });
  }
  while (
    points.length > 1 &&
    Math.hypot(
      (points[0] as Vec2).x - (points[points.length - 1] as Vec2).x,
      (points[0] as Vec2).z - (points[points.length - 1] as Vec2).z,
    ) <= RING_EPSILON
  ) {
    points.pop();
  }
  return points;
}

/** Signed plan area; negative is what an upward-facing triangle needs. */
export function signedArea(ring: readonly Vec2[]): number {
  let area = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index] as Vec2;
    const b = ring[(index + 1) % ring.length] as Vec2;
    area += a.x * b.z - b.x * a.z;
  }
  return area / 2;
}

export function ringWindsUp(ring: readonly Vec2[]): boolean {
  return signedArea(ring) < 0;
}

export function reverseRing(ring: readonly Vec2[]): Vec2[] {
  return [...ring].reverse();
}

/** Winding for an upward-facing surface in the east/up/south frame. */
export function orientUp(ring: readonly Vec2[]): Vec2[] {
  return ringWindsUp(ring) ? [...ring] : reverseRing(ring);
}

/** Winding for a hole inside an upward-facing surface (opposite the outer ring). */
export function orientHole(ring: readonly Vec2[]): Vec2[] {
  return ringWindsUp(ring) ? reverseRing(ring) : [...ring];
}

/** Ray-casting test used by shoreline sampling and valid-hole checks. */
export function pointInRing(point: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index] as Vec2;
    const b = ring[previous] as Vec2;
    const crosses =
      a.z > point.z !== b.z > point.z &&
      point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function pointInArea(point: Vec2, area: GeoArea): boolean {
  const outer = openRing(area.footprint.outer);
  if (outer.length < 3 || !pointInRing(point, outer)) return false;
  return !area.footprint.holes.some((hole) => {
    const ring = openRing(hole);
    return ring.length >= 3 && pointInRing(point, ring);
  });
}

export function classifyWater(area: GeoArea): WaterKind {
  const tags = area.tags;
  const water = (tags.water ?? "").toLowerCase();
  if (water === "river" || water === "stream" || water === "canal" || tags.maritime === "yes") {
    return "river";
  }
  if (
    water === "harbour" ||
    water === "dock" ||
    water === "basin" ||
    tags.landuse === "harbour" ||
    tags.harbour === "yes"
  ) {
    return "harbour";
  }
  return "pond";
}

interface HalfPlane {
  readonly axis: "x" | "z";
  readonly value: number;
  readonly keepGreater: boolean;
}

function clipHalfPlane(ring: readonly Vec2[], plane: HalfPlane): Vec2[] {
  const output: Vec2[] = [];
  for (let index = 0; index < ring.length; index++) {
    const current = ring[index] as Vec2;
    const previous = ring[(index + ring.length - 1) % ring.length] as Vec2;
    const currentValue = plane.axis === "x" ? current.x : current.z;
    const previousValue = plane.axis === "x" ? previous.x : previous.z;
    const currentInside = plane.keepGreater
      ? currentValue >= plane.value
      : currentValue <= plane.value;
    const previousInside = plane.keepGreater
      ? previousValue >= plane.value
      : previousValue <= plane.value;
    if (currentInside !== previousInside) {
      const denominator = currentValue - previousValue;
      const t =
        Math.abs(denominator) <= PLAN_EPSILON ? 0 : (plane.value - previousValue) / denominator;
      output.push({
        x: previous.x + (current.x - previous.x) * t,
        z: previous.z + (current.z - previous.z) * t,
      });
    }
    if (currentInside) output.push({ x: current.x, z: current.z });
  }
  return output;
}

/** Sutherland–Hodgman clip to a tile. Idempotent for already-clipped input. */
export function clipRingToBounds(ring: readonly Vec2[], bounds: BoundsXZ): Vec2[] {
  let clipped = openRing(ring);
  for (const plane of [
    { axis: "x", value: bounds.minX, keepGreater: true },
    { axis: "x", value: bounds.maxX, keepGreater: false },
    { axis: "z", value: bounds.minZ, keepGreater: true },
    { axis: "z", value: bounds.maxZ, keepGreater: false },
  ] as const) {
    if (clipped.length < 3) return [];
    clipped = clipHalfPlane(clipped, plane);
  }
  return clipped.length >= 3 ? clipped : [];
}

function snapValue(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

function lockToBounds(value: number, min: number, max: number): number {
  if (Math.abs(value - min) <= RING_EPSILON) return min;
  if (Math.abs(value - max) <= RING_EPSILON) return max;
  return value;
}

/** Quantise plan coordinates while keeping tile edges exactly on the edge. */
export function snapRing(ring: readonly Vec2[], bounds: BoundsXZ, grid: number): Vec2[] {
  const snapped: Vec2[] = [];
  for (const point of ring) {
    const x = lockToBounds(snapValue(point.x, grid), bounds.minX, bounds.maxX);
    const z = lockToBounds(snapValue(point.z, grid), bounds.minZ, bounds.maxZ);
    const previous = snapped[snapped.length - 1];
    if (
      previous &&
      Math.abs(previous.x - x) <= RING_EPSILON &&
      Math.abs(previous.z - z) <= RING_EPSILON
    ) {
      continue;
    }
    snapped.push({ x, z });
  }
  while (snapped.length > 1) {
    const first = snapped[0] as Vec2;
    const last = snapped[snapped.length - 1] as Vec2;
    if (Math.abs(first.x - last.x) <= RING_EPSILON && Math.abs(first.z - last.z) <= RING_EPSILON) {
      snapped.pop();
      continue;
    }
    break;
  }
  return snapped;
}

/** Remove points that lie on a straight run, keeping the ring closed. */
export function simplifyRing(ring: readonly Vec2[]): Vec2[] {
  if (ring.length <= 3) return [...ring];
  const kept: Vec2[] = [];
  for (let index = 0; index < ring.length; index++) {
    const previous = ring[(index + ring.length - 1) % ring.length] as Vec2;
    const current = ring[index] as Vec2;
    const next = ring[(index + 1) % ring.length] as Vec2;
    const ax = current.x - previous.x;
    const az = current.z - previous.z;
    const bx = next.x - current.x;
    const bz = next.z - current.z;
    const cross = ax * bz - az * bx;
    const dot = ax * bx + az * bz;
    if (Math.abs(cross) <= RING_EPSILON * 8 && dot >= 0) continue;
    kept.push(current);
  }
  return kept.length >= 3 ? kept : [...ring];
}

export interface SeamInsertion {
  readonly ring: Vec2[];
  readonly inserted: number;
}

/**
 * Subdivide every ring segment that lies on a tile edge on a global metre
 * lattice. Both tiles sharing the edge produce the same points, welding the
 * two triangulations. Idempotent.
 */
export function insertSeamVertices(
  ring: readonly Vec2[],
  bounds: BoundsXZ,
  step: number,
): SeamInsertion {
  if (step <= 0 || ring.length < 3) return { ring: [...ring], inserted: 0 };
  const output: Vec2[] = [];
  let inserted = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index] as Vec2;
    const b = ring[(index + 1) % ring.length] as Vec2;
    output.push(a);

    const near = (value: number, target: number) => Math.abs(value - target) <= RING_EPSILON;
    let axis: "x" | "z" | null = null;
    let fixed = 0;
    if (near(a.x, bounds.minX) && near(b.x, bounds.minX)) {
      axis = "x";
      fixed = bounds.minX;
    } else if (near(a.x, bounds.maxX) && near(b.x, bounds.maxX)) {
      axis = "x";
      fixed = bounds.maxX;
    } else if (near(a.z, bounds.minZ) && near(b.z, bounds.minZ)) {
      axis = "z";
      fixed = bounds.minZ;
    } else if (near(a.z, bounds.maxZ) && near(b.z, bounds.maxZ)) {
      axis = "z";
      fixed = bounds.maxZ;
    }
    if (!axis) continue;

    const from = axis === "x" ? a.z : a.x;
    const to = axis === "x" ? b.z : b.x;
    const direction = Math.sign(to - from);
    if (direction === 0 || Math.abs(to - from) <= RING_EPSILON) continue;

    const first = Math.ceil(Math.min(from, to) / step - 1e-9) * step;
    const last = Math.floor(Math.max(from, to) / step + 1e-9) * step;
    const points: number[] = [];
    for (let value = first; value <= last + 1e-9; value += step) {
      if (value <= Math.min(from, to) + RING_EPSILON) continue;
      if (value >= Math.max(from, to) - RING_EPSILON) continue;
      points.push(value);
    }
    if (direction < 0) points.reverse();
    for (const value of points) {
      output.push(axis === "x" ? { x: fixed, z: value } : { x: value, z: fixed });
      inserted++;
    }
  }
  return { ring: output, inserted };
}

/** Triangulate an upward-facing ring set and return world-space plan triangles. */
export function triangulateWaterRing(
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
): { a: Vec2; b: Vec2; c: Vec2 }[] {
  const contour = orientUp(outer);
  if (contour.length < 3) return [];
  const holeRings = holes
    .map((hole) => orientHole(openRing(hole)))
    .filter((ring) => ring.length >= 3);
  const points = [...contour, ...holeRings.flat()];
  const triangles = THREE.ShapeUtils.triangulateShape(
    contour.map((point) => new THREE.Vector2(point.x, point.z)),
    holeRings.map((ring) => ring.map((point) => new THREE.Vector2(point.x, point.z))),
  );
  const out: { a: Vec2; b: Vec2; c: Vec2 }[] = [];
  for (const [ia, ib, ic] of triangles) {
    const a = points[ia as number];
    const b = points[ib as number];
    const c = points[ic as number];
    if (!a || !b || !c) continue;
    const normalY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (Math.abs(normalY) <= PLAN_EPSILON) continue;
    out.push(normalY > 0 ? { a, b, c } : { a, b: c, c: b });
  }
  return out;
}

function ringBounds(ring: readonly Vec2[]): BoundsXZ {
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const point of ring) {
    if (point.x < minX) minX = point.x;
    if (point.z < minZ) minZ = point.z;
    if (point.x > maxX) maxX = point.x;
    if (point.z > maxZ) maxZ = point.z;
  }
  return { minX, minZ, maxX, maxZ };
}

function boundsOverlap(a: BoundsXZ, b: BoundsXZ): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxZ >= b.minZ && a.minZ <= b.maxZ;
}

export interface PreparedWaterArea {
  readonly area: GeoArea;
  readonly kind: WaterKind;
  readonly outer: Vec2[];
  readonly holes: Vec2[][];
  readonly seamVertices: number;
}

/**
 * Clip, snap, weld and validate one water area. Exposed for shoreline fields
 * and tests; callers normally use `buildChunkWaterGeometry`.
 */
export function prepareWaterArea(
  area: GeoArea,
  bounds: BoundsXZ,
  options: WaterGeometryOptions = {},
): PreparedWaterArea | undefined {
  const grid = options.grid ?? WATER_GRID;
  const seamStep = options.seamStep ?? WATER_SEAM_STEP;
  const source = openRing(area.footprint.outer);
  if (source.length < 3 || !boundsOverlap(ringBounds(source), bounds)) return undefined;

  let outer = clipRingToBounds(source, bounds);
  if (outer.length < 3) return undefined;
  outer = simplifyRing(snapRing(outer, bounds, grid));
  if (outer.length < 3) return undefined;

  let seamVertices = 0;
  const weldedOuter = insertSeamVertices(outer, bounds, seamStep);
  outer = weldedOuter.ring;
  seamVertices += weldedOuter.inserted;

  const holes: Vec2[][] = [];
  for (const hole of area.footprint.holes) {
    let clipped = clipRingToBounds(openRing(hole), bounds);
    if (clipped.length < 3) continue;
    clipped = simplifyRing(snapRing(clipped, bounds, grid));
    if (clipped.length < 3) continue;
    const weldedHole = insertSeamVertices(clipped, bounds, seamStep);
    const ring = weldedHole.ring;
    if (!holeInsideOuter(ring, outer)) continue;
    holes.push(ring);
    seamVertices += weldedHole.inserted;
  }

  if (Math.abs(signedArea(outer)) < PLAN_EPSILON) return undefined;
  return { area, kind: classifyWater(area), outer, holes, seamVertices };
}

function holeInsideOuter(hole: Vec2[], outer: Vec2[]): boolean {
  if (hole.length < 3 || Math.abs(signedArea(hole)) <= PLAN_EPSILON) return false;
  const centroid = hole.reduce(
    (sum, point) => ({ x: sum.x + point.x / hole.length, z: sum.z + point.z / hole.length }),
    { x: 0, z: 0 },
  );
  return pointInRing(centroid, outer);
}

const KIND_VALUE: Record<WaterKind, number> = { river: 0, harbour: 1, pond: 2 };

/** Build the welded, horizontally flat water surface for one chunk. */
export function buildChunkWaterGeometry(
  chunk: WorldChunk,
  options: WaterGeometryOptions = {},
): ChunkWaterGeometry {
  const started = performance.now();
  const waterLevel = options.waterLevel ?? WATER_LEVEL;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const kinds: number[] = [];
  const indices: number[] = [];
  const warnings: string[] = [];
  let accepted = 0;
  let rejected = 0;
  let seamVertices = 0;
  let triangles = 0;

  for (const area of chunk.water) {
    const prepared = prepareWaterArea(area, chunk.bounds, options);
    if (!prepared) {
      rejected++;
      warnings.push(`${area.id}: empty or degenerate water footprint after clipping`);
      continue;
    }
    const trianglesForArea = triangulateWaterRing(prepared.outer, prepared.holes);
    if (trianglesForArea.length === 0) {
      rejected++;
      warnings.push(`${area.id}: no upward-facing triangles`);
      continue;
    }
    const lookup = new Map<string, number>();
    for (const point of [...prepared.outer, ...prepared.holes.flat()]) {
      lookup.set(`${point.x}|${point.z}`, positions.length / 3);
      positions.push(point.x, waterLevel, point.z);
      normals.push(0, 1, 0);
      uvs.push(point.x, point.z);
      kinds.push(KIND_VALUE[prepared.kind]);
    }
    for (const triangle of trianglesForArea) {
      const ia = lookup.get(`${triangle.a.x}|${triangle.a.z}`);
      const ib = lookup.get(`${triangle.b.x}|${triangle.b.z}`);
      const ic = lookup.get(`${triangle.c.x}|${triangle.c.z}`);
      if (ia === undefined || ib === undefined || ic === undefined) continue;
      indices.push(ia, ib, ic);
    }
    triangles += trianglesForArea.length;
    seamVertices += prepared.seamVertices;
    accepted++;
  }

  const vertices = positions.length / 3;
  const geometry = new THREE.BufferGeometry();
  if (vertices > 0) {
    geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(normals), 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(Float32Array.from(uvs), 2));
    geometry.setAttribute("aWaterKind", new THREE.BufferAttribute(Float32Array.from(kinds), 1));
    geometry.setIndex(
      new THREE.BufferAttribute(
        vertices > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices),
        1,
      ),
    );
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  } else {
    geometry.boundingBox = new THREE.Box3();
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  }

  const bytesPerIndex = vertices > 65535 ? 4 : 2;
  const stats: WaterGeometryStats = {
    chunkId: chunk.id,
    areas: chunk.water.length,
    accepted,
    rejected,
    vertices,
    triangles,
    seamVertices,
    drawnVertices: indices.length,
    drawCalls: indices.length > 0 ? 1 : 0,
    estimatedBytes:
      (positions.length + normals.length + uvs.length + kinds.length) * 4 +
      indices.length * bytesPerIndex,
    waterLevel,
    buildMs: performance.now() - started,
  };
  geometry.userData.water = stats;
  return { geometry, stats, warnings };
}

function waterMeshes(
  chunks: readonly WorldChunk[],
  material: THREE.Material,
  options: WaterGeometryOptions,
): { meshes: THREE.Mesh[]; stats: WaterGeometryStats[] } {
  const meshes: THREE.Mesh[] = [];
  const stats: WaterGeometryStats[] = [];
  for (const chunk of chunks) {
    if (chunk.water.length === 0) continue;
    const built = buildChunkWaterGeometry(chunk, options);
    stats.push(built.stats);
    if (built.stats.triangles === 0) continue;
    const mesh = new THREE.Mesh(built.geometry, material);
    mesh.name = `water:${chunk.id}`;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.userData.water = built.stats;
    meshes.push(mesh);
  }
  return { meshes, stats };
}

/** One mesh and one draw call per water-bearing chunk. */
export function buildWaterGroup(
  chunks: readonly WorldChunk[],
  material: THREE.Material,
  options: WaterGeometryOptions = {},
): WaterGroupResult {
  const started = performance.now();
  const group = new THREE.Group();
  group.name = "tagus-water";
  const { meshes, stats } = waterMeshes(chunks, material, options);
  for (const mesh of meshes) group.add(mesh);
  return {
    group,
    stats,
    totals: {
      chunks: stats.length,
      areas: stats.reduce((sum, entry) => sum + entry.areas, 0),
      vertices: stats.reduce((sum, entry) => sum + entry.vertices, 0),
      triangles: stats.reduce((sum, entry) => sum + entry.triangles, 0),
      drawCalls: stats.reduce((sum, entry) => sum + entry.drawCalls, 0),
      buildMs: performance.now() - started,
    },
  };
}

export function disposeWaterGeometry(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
}

export function disposeWaterGroup(group: THREE.Group): void {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  group.clear();
}

/** Boundary vertices on one tile edge, sorted for exact seam comparison. */
export function edgeVertices(
  geometry: THREE.BufferGeometry,
  axis: "x" | "z",
  value: number,
): { along: number; y: number }[] {
  const position = geometry.getAttribute("position");
  const result: { along: number; y: number }[] = [];
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    if (axis === "x" && Math.abs(x - value) <= 1e-9) result.push({ along: z, y });
    if (axis === "z" && Math.abs(z - value) <= 1e-9) result.push({ along: x, y });
  }
  return result.sort((a, b) => a.along - b.along);
}
