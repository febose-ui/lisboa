import type { BoundsXZ, GeoArea, Vec2 } from "../../contracts";
import type { Tint } from "./height";

/**
 * Facade identity (R8.1). The facade shader (src/stubs/lisbon-style.ts) derives
 * every per-building choice from one number, `fract(wall.r * 27.9)`: the
 * plaster palette, and through `fract(tint * 17.9)` the bay pattern (doors,
 * arches, shutters, sills, tile panels, joinery paint). Two touching buildings
 * that land in the same palette and bay bucket read as one long building.
 *
 * `distinguishNeighbours` nudges the wall red channel of a chunk's interior
 * buildings until no touching neighbour shares that pair. Only the hash input
 * moves: unpainted walls take their colour from the palette, never from the
 * vertex colour itself. The pair excludes the roof on purpose: roofs differ by
 * LOD (pitched roofs stop at LOD 1), and a tint that depended on them would
 * change colour on a tile swap. Requiring palette + bay to differ is stricter
 * than requiring palette + bay + roof to differ.
 */

/** Upper bounds of the plaster palette buckets in `lisbonPlaster`. */
export const PLASTER_STOPS = [0.22, 0.4, 0.53, 0.61, 0.65, 0.71, 0.8, 0.91] as const;

/** Every `architecture` threshold the facade shader branches on. */
export const BAY_STOPS = [0.37, 0.4, 0.42, 0.44, 0.45, 0.5, 0.53, 0.7, 0.75, 0.76, 0.85] as const;

/** Gap within which two footprints count as touching (party walls, slivers). */
export const ADJACENT_GAP_M = 0.6;

const fract = (value: number) => value - Math.floor(value);
const f32 = Math.fround;

/** The shader's `lisbonTint`, in float32 like the GPU. */
export function facadeTint(wallRed: number) {
  return fract(f32(f32(wallRed) * f32(27.9)));
}

function bucket(value: number, stops: readonly number[]) {
  let index = 0;
  while (index < stops.length && value >= stops[index]!) index++;
  return index;
}

export interface FacadeIdentity {
  readonly palette: number;
  readonly bays: number;
}

export function facadeIdentity(wall: Tint): FacadeIdentity {
  const tint = facadeTint(wall[0]);
  return {
    palette: bucket(tint, PLASTER_STOPS),
    bays: bucket(fract(f32(tint * f32(17.9))), BAY_STOPS),
  };
}

/** Identity key; surveyed paint shows its own colour instead of a palette. */
export function facadeKey(wall: Tint, painted: boolean) {
  if (painted) return `paint:${wall.map((c) => Math.round(c * 64)).join(",")}`;
  const { palette, bays } = facadeIdentity(wall);
  return `${palette}:${bays}`;
}

function ringBox(ring: readonly Vec2[]) {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (const { x, z } of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const length = dx * dx + dz * dz;
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

function ringsTouch(a: readonly Vec2[], b: readonly Vec2[], gap: number) {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const point of from) {
      for (let i = 0; i < to.length; i++) {
        if (pointSegmentDistance(point, to[i]!, to[(i + 1) % to.length]!) <= gap) return true;
      }
    }
  }
  return false;
}

/**
 * Neighbour lists for outer rings that touch within `gap` metres. Pieces of
 * one building (same id, split at a chunk seam) are not neighbours.
 */
export function touchingNeighbours(
  areas: readonly Pick<GeoArea, "id" | "footprint">[],
  gap = ADJACENT_GAP_M,
): number[][] {
  const boxes = areas.map((area) => ringBox(area.footprint.outer));
  const order = areas.map((_, index) => index).sort((a, b) => boxes[a]!.minX - boxes[b]!.minX);
  const neighbours: number[][] = areas.map(() => []);
  for (let i = 0; i < order.length; i++) {
    const a = order[i]!;
    const boxA = boxes[a]!;
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j]!;
      const boxB = boxes[b]!;
      if (boxB.minX > boxA.maxX + gap) break;
      if (boxB.minZ > boxA.maxZ + gap || boxA.minZ > boxB.maxZ + gap) continue;
      if (areas[a]!.id === areas[b]!.id) continue;
      if (!ringsTouch(areas[a]!.footprint.outer, areas[b]!.footprint.outer, gap)) continue;
      neighbours[a]!.push(b);
      neighbours[b]!.push(a);
    }
  }
  return neighbours;
}

/**
 * Red-channel step between attempts: 27.9 × 0.0123 moves the tint by 0.343,
 * which walks every palette and bay bucket within a few steps.
 */
const RED_STEP = 0.0123;
const ATTEMPTS = 12;

export interface DistinctTintInput {
  readonly wall: Tint;
  /** Surveyed paint, or a building whose tint must not move. */
  readonly fixed: boolean;
  readonly painted: boolean;
}

/**
 * Returns wall tints in which no two touching buildings share a facade key,
 * as far as the movable buildings allow. Fixed buildings keep their tint:
 * surveyed paint, and buildings that cross the chunk edge, whose other piece
 * in the next chunk must get the same colour without seeing this chunk.
 */
export function distinguishNeighbours(
  inputs: readonly DistinctTintInput[],
  neighbours: readonly (readonly number[])[],
): Tint[] {
  const walls: Tint[] = inputs.map(({ wall }) => wall);
  const settled = inputs.map(({ fixed }) => fixed);
  const keyOf = (index: number) => facadeKey(walls[index]!, inputs[index]!.painted);
  for (let index = 0; index < inputs.length; index++) {
    if (settled[index]) continue;
    const taken = new Set(neighbours[index]!.filter((other) => settled[other]).map(keyOf));
    const [r, g, b] = inputs[index]!.wall;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const shifted = r + attempt * RED_STEP;
      const candidate: Tint = [shifted > 1 ? shifted - 12 * RED_STEP : shifted, g, b];
      if (!taken.has(facadeKey(candidate, false))) {
        walls[index] = candidate;
        break;
      }
    }
    settled[index] = true;
  }
  return walls;
}

/** True when any vertex of the footprint lies on the chunk edge. */
export function touchesChunkEdge(outer: readonly Vec2[], bounds: BoundsXZ, epsilon: number) {
  return outer.some(
    ({ x, z }) =>
      Math.abs(x - bounds.minX) <= epsilon ||
      Math.abs(x - bounds.maxX) <= epsilon ||
      Math.abs(z - bounds.minZ) <= epsilon ||
      Math.abs(z - bounds.maxZ) <= epsilon,
  );
}
