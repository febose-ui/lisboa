import type { TerrainSampler, Vec2 } from "../../contracts";

/**
 * Survey maths shared by the W06 landmark models.
 *
 * A landmark is authored in its own metric frame: local +X runs across the
 * public frontage, local +Z points out of the frontage and local Y is up. The
 * footprint gives the centre, the frontage gives the yaw and the ground is
 * injected (or sampled just outside the frontage, because the GLO-30 surface
 * model over a monument reads the roof, not the pavement).
 */
export interface LandmarkFrame {
  /** Footprint centroid in game X/Z metres. */
  readonly centre: Vec2;
  /** Three.js `Object3D.rotation.y`; local +Z maps onto `frontage`. */
  readonly yaw: number;
  /** Unit frontage normal in game X/Z. */
  readonly frontage: Vec2;
}

export interface FootprintSurvey extends LandmarkFrame {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly depth: number;
  readonly areaM2: number;
  readonly groundY: number;
  /** Source ring, unchanged, in game X/Z. */
  readonly ring: readonly Vec2[];
}

export interface GroundResolveOptions {
  readonly sampler?: TerrainSampler;
  /** Explicit street/platform height. Always wins over the sampler. */
  readonly groundY?: number;
  /**
   * Metres outside the frontage used when sampling. Landmark footprints sit on
   * top of the DSM, so the pavement has to be read from the public side.
   */
  readonly groundSampleOffsetM?: number;
  /** Lateral samples either side of the centre line. Defaults to [-8, 0, 8]. */
  readonly groundSampleSpreadM?: number[];
  /** Fallback when neither `groundY` nor a sampler can answer. */
  readonly fallbackGroundY?: number;
}

export interface FootprintSurveyOptions extends GroundResolveOptions {
  readonly id?: string;
  readonly name?: string;
  readonly frontage: Vec2;
}

export interface OrientedExtents {
  readonly width: number;
  readonly depth: number;
  readonly minLocalX: number;
  readonly maxLocalX: number;
  readonly minLocalZ: number;
  readonly maxLocalZ: number;
}

const EPSILON = 1e-9;

export function lengthXZ(v: Vec2): number {
  return Math.hypot(v.x, v.z);
}

export function normalizeXZ(v: Vec2, fallback: Vec2 = { x: 0, z: 1 }): Vec2 {
  const length = lengthXZ(v);
  if (length <= EPSILON) return fallback;
  return { x: v.x / length, z: v.z / length };
}

export function signedArea(ring: readonly Vec2[]): number {
  let total = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if (!a || !b) continue;
    total += a.x * b.z - b.x * a.z;
  }
  return total / 2;
}

export function polygonArea(ring: readonly Vec2[]): number {
  return Math.abs(signedArea(ring));
}

/** Area-weighted centroid; falls back to the vertex mean for degenerate rings. */
export function polygonCentroid(ring: readonly Vec2[]): Vec2 {
  let cross = 0;
  let x = 0;
  let z = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if (!a || !b) continue;
    const factor = a.x * b.z - b.x * a.z;
    cross += factor;
    x += (a.x + b.x) * factor;
    z += (a.z + b.z) * factor;
  }
  if (Math.abs(cross) <= EPSILON) {
    let sx = 0;
    let sz = 0;
    for (const point of ring) {
      sx += point.x;
      sz += point.z;
    }
    const count = Math.max(1, ring.length);
    return { x: sx / count, z: sz / count };
  }
  return { x: x / (3 * cross), z: z / (3 * cross) };
}

/** `Object3D.rotation.y` whose local +Z points along `frontage`. */
export function yawFromFrontage(frontage: Vec2): number {
  const axis = normalizeXZ(frontage);
  return Math.atan2(axis.x, axis.z);
}

export function frontageFromYaw(yaw: number): Vec2 {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

export function localBasis(yaw: number): { right: Vec2; forward: Vec2 } {
  return {
    right: { x: Math.cos(yaw), z: -Math.sin(yaw) },
    forward: { x: Math.sin(yaw), z: Math.cos(yaw) },
  };
}

/** Projects a world ring onto the landmark frame and reports its extents. */
export function orientedExtents(ring: readonly Vec2[], centre: Vec2, yaw: number): OrientedExtents {
  const { right, forward } = localBasis(yaw);
  let minLocalX = Number.POSITIVE_INFINITY;
  let maxLocalX = Number.NEGATIVE_INFINITY;
  let minLocalZ = Number.POSITIVE_INFINITY;
  let maxLocalZ = Number.NEGATIVE_INFINITY;
  for (const point of ring) {
    const dx = point.x - centre.x;
    const dz = point.z - centre.z;
    const x = dx * right.x + dz * right.z;
    const z = dx * forward.x + dz * forward.z;
    minLocalX = Math.min(minLocalX, x);
    maxLocalX = Math.max(maxLocalX, x);
    minLocalZ = Math.min(minLocalZ, z);
    maxLocalZ = Math.max(maxLocalZ, z);
  }
  return {
    width: maxLocalX - minLocalX,
    depth: maxLocalZ - minLocalZ,
    minLocalX,
    maxLocalX,
    minLocalZ,
    maxLocalZ,
  };
}

/**
 * Ground for a landmark: explicit injection, else the lowest pavement sample
 * just outside the public frontage, else the same ring resting at `fallback`.
 */
export function resolveLandmarkGround(
  survey: Pick<FootprintSurvey, "centre" | "yaw" | "depth">,
  options: GroundResolveOptions = {},
): number {
  const fallback = options.fallbackGroundY ?? 0;
  if (options.groundY !== undefined && Number.isFinite(options.groundY)) {
    return options.groundY;
  }
  const sampler = options.sampler;
  if (!sampler) return fallback;
  const frontage = frontageFromYaw(survey.yaw);
  const right = localBasis(survey.yaw).right;
  const offset = options.groundSampleOffsetM ?? 4;
  const spread = options.groundSampleSpreadM ?? [-8, 0, 8];
  let lowest: number | undefined;
  for (const lateral of spread) {
    const x = survey.centre.x + frontage.x * (survey.depth / 2 + offset) + right.x * lateral;
    const z = survey.centre.z + frontage.z * (survey.depth / 2 + offset) + right.z * lateral;
    const height = sampler.getHeightAt(x, z);
    if (height === undefined || !Number.isFinite(height)) continue;
    lowest = lowest === undefined ? height : Math.min(lowest, height);
  }
  return lowest ?? fallback;
}

/**
 * Derives the placement frame from a surveyed OSM ring. `frontage` is the
 * outward normal of the public facade, so the model's local +Z opens onto the
 * square, street or river.
 */
export function surveyFootprint(
  ring: readonly Vec2[],
  options: FootprintSurveyOptions,
): FootprintSurvey {
  if (ring.length < 3) {
    throw new Error("A landmark survey needs a ring with at least three points");
  }
  const centre = polygonCentroid(ring);
  const yaw = yawFromFrontage(options.frontage);
  const extents = orientedExtents(ring, centre, yaw);
  const depth = Math.max(1, extents.depth);
  const groundY = resolveLandmarkGround({ centre, yaw, depth }, options);
  return {
    id: options.id ?? "survey",
    name: options.name ?? "Landmark",
    centre,
    yaw,
    frontage: frontageFromYaw(yaw),
    width: extents.width,
    depth,
    areaM2: polygonArea(ring),
    groundY,
    ring: ring.map((point) => ({ x: point.x, z: point.z })),
  };
}

/** True when `point` lies inside `ring` (even-odd rule, boundary is inside). */
export function pointInRing(point: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index];
    const b = ring[previous];
    if (!a || !b) continue;
    const crosses = a.z > point.z !== b.z > point.z;
    if (!crosses) continue;
    const x = ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
    if (point.x < x) inside = !inside;
  }
  return inside;
}

/** World ring to landmark-local X/Z, for fitting tests and decoration passes. */
export function toLocalXZ(point: Vec2, centre: Vec2, yaw: number): Vec2 {
  const { right, forward } = localBasis(yaw);
  const dx = point.x - centre.x;
  const dz = point.z - centre.z;
  return { x: dx * right.x + dz * right.z, z: dx * forward.x + dz * forward.z };
}
