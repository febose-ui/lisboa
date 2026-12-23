import type { BoundsXZ, PolygonFootprint, Vec2, Vec3 } from "../../contracts";
import { footprintCentroid, ringArea, type NormalizedFootprint } from "./footprint";
import { roofSkeleton, triangulate, type RoofSkeleton } from "./skeleton";
import { parseLevelsTag, type ResolvedBuildingHeight } from "./height";

/**
 * Deliberately small pitched-roof vocabulary. OSM roof shapes outside this set
 * go to `planHippedRoof`, and domes and other curved ones stay flat.
 */
export type RoofShape = "flat" | "gabled" | "hipped" | "pyramidal" | "skillion";

/** `undefined` means the tag was absent; `unsupported` is an explicit fallback. */
export type ParsedRoofShape = RoofShape | "unsupported";

export interface RoofFace {
  /** Windings are already corrected: roof faces point up, gables point outward. */
  readonly a: Vec3;
  readonly b: Vec3;
  readonly c: Vec3;
  readonly kind: "roof" | "gable";
}

export interface RoofRidge {
  readonly start: Vec2;
  readonly end: Vec2;
}

export interface PitchedRoofPlan {
  readonly shape: Exclude<RoofShape, "flat">;
  /** Whether the shape came from `roof:shape` or from the conservative default. */
  readonly shapeSource: "tag" | "default";
  /** Horizontal wall top. Walls stop here when a plan is produced. */
  readonly eaveY: number;
  /** Highest roof point. Always `ResolvedBuildingHeight.topY`. */
  readonly ridgeY: number;
  readonly roofHeight: number;
  readonly ridge: RoofRidge | null;
  readonly faces: readonly RoofFace[];
}

export const DEFAULT_ROOF_PITCH_DEGREES = 30;
/** Roofs never consume more than this share of the wall-plus-roof height. */
export const MAX_ROOF_HEIGHT_FRACTION = 0.45;
export const MIN_PITCHED_ROOF_HEIGHT = 0.5;
export const MAX_PITCHED_ROOF_HEIGHT = 8;
/** Covered-area threshold for treating a footprint as a rectangle. */
export const RECTANGLE_COVERAGE = 0.94;

const SHAPE_ALIASES: Readonly<Record<string, RoofShape>> = {
  flat: "flat",
  gabled: "gabled",
  gable: "gabled",
  hipped: "hipped",
  hip: "hipped",
  pyramidal: "pyramidal",
  pyramid: "pyramidal",
  skillion: "skillion",
  shed: "skillion",
  lean_to: "skillion",
};

const COMPASS_DEGREES: Readonly<Record<string, number>> = {
  n: 0,
  north: 0,
  nne: 22.5,
  ne: 45,
  northeast: 45,
  ene: 67.5,
  e: 90,
  east: 90,
  ese: 112.5,
  se: 135,
  southeast: 135,
  sse: 157.5,
  s: 180,
  south: 180,
  ssw: 202.5,
  sw: 225,
  southwest: 225,
  wsw: 247.5,
  w: 270,
  west: 270,
  wnw: 292.5,
  nw: 315,
  northwest: 315,
  nnw: 337.5,
};

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export function parseRoofShape(value: string | undefined): ParsedRoofShape | undefined {
  if (value === undefined) return undefined;
  const key = normalizeKey(value);
  if (key === "") return undefined;
  return Object.hasOwn(SHAPE_ALIASES, key) ? SHAPE_ALIASES[key] : "unsupported";
}

/** `roof:angle` in degrees, accepting a trailing degree symbol. */
export function parseRoofAngle(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?$/.exec(value.trim());
  if (!match) return undefined;
  const degrees = Number(match[1]);
  if (!Number.isFinite(degrees) || degrees <= 0 || degrees >= 85) return undefined;
  return degrees;
}

/**
 * `roof:direction` as a compass bearing in degrees. Accepts a number (0 = north,
 * 90 = east) or a compass abbreviation.
 */
export function parseRoofDirection(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim().toLowerCase();
  if (text === "") return undefined;
  if (Object.hasOwn(COMPASS_DEGREES, text)) return COMPASS_DEGREES[text];
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?$/.exec(text);
  if (!match) return undefined;
  const degrees = Number(match[1]);
  if (!Number.isFinite(degrees)) return undefined;
  return ((degrees % 360) + 360) % 360;
}

export function parseRoofOrientation(value: string | undefined): "along" | "across" | undefined {
  if (value === undefined) return undefined;
  const key = normalizeKey(value);
  if (key === "along") return "along";
  if (key === "across") return "across";
  return undefined;
}

function crossY(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function isConvexRing(ring: readonly Vec2[]): boolean {
  if (ring.length < 3) return false;
  let sign = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index] as Vec2;
    const b = ring[(index + 1) % ring.length] as Vec2;
    const c = ring[(index + 2) % ring.length] as Vec2;
    const cross = crossY(a, b, c);
    if (Math.abs(cross) < 1e-9) continue;
    const next = cross > 0 ? 1 : -1;
    if (sign === 0) sign = next;
    else if (sign !== next) return false;
  }
  return sign !== 0;
}

/** Monotone-chain hull in the contract's x/z plane. */
function convexHull(points: readonly Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.z - b.z : a.x - b.x));
  if (sorted.length < 3) return sorted;
  const half = (source: readonly Vec2[]): Vec2[] => {
    const result: Vec2[] = [];
    for (const point of source) {
      while (result.length >= 2) {
        const a = result[result.length - 2] as Vec2;
        const b = result[result.length - 1] as Vec2;
        if (crossY(a, b, point) > 1e-9) break;
        result.pop();
      }
      result.push(point);
    }
    result.pop();
    return result;
  };
  const lower = half(sorted);
  const upper = half([...sorted].reverse());
  return [...lower, ...upper];
}

export interface AlignedRect {
  readonly centre: Vec2;
  /** Long axis of the rectangle, unit length. */
  readonly axis: Vec2;
  /** `axis` rotated 90° clockwise in x/z, unit length. */
  readonly perpendicular: Vec2;
  readonly halfAlong: number;
  readonly halfAcross: number;
  readonly area: number;
}

function rectForAxis(points: readonly Vec2[], rawAxis: Vec2): AlignedRect | undefined {
  const length = Math.hypot(rawAxis.x, rawAxis.z);
  if (length <= 1e-9) return undefined;
  const axis = { x: rawAxis.x / length, z: rawAxis.z / length };
  const perpendicular = { x: -axis.z, z: axis.x };
  let minAlong = Number.POSITIVE_INFINITY;
  let maxAlong = Number.NEGATIVE_INFINITY;
  let minAcross = Number.POSITIVE_INFINITY;
  let maxAcross = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    const along = point.x * axis.x + point.z * axis.z;
    const across = point.x * perpendicular.x + point.z * perpendicular.z;
    if (along < minAlong) minAlong = along;
    if (along > maxAlong) maxAlong = along;
    if (across < minAcross) minAcross = across;
    if (across > maxAcross) maxAcross = across;
  }
  if (!(maxAlong > minAlong) || !(maxAcross > minAcross)) return undefined;

  const centreAlong = (minAlong + maxAlong) / 2;
  const centreAcross = (minAcross + maxAcross) / 2;
  const centre = {
    x: centreAlong * axis.x + centreAcross * perpendicular.x,
    z: centreAlong * axis.z + centreAcross * perpendicular.z,
  };
  const halfAlong = (maxAlong - minAlong) / 2;
  const halfAcross = (maxAcross - minAcross) / 2;
  const area = (maxAlong - minAlong) * (maxAcross - minAcross);
  return {
    centre,
    axis,
    perpendicular,
    halfAlong,
    halfAcross,
    area,
  };
}

/** Minimum-area enclosing rectangle, with `axis` oriented along the long side. */
export function minimumAreaRectangle(points: readonly Vec2[]): AlignedRect | undefined {
  const hull = convexHull(points);
  if (hull.length < 3) return undefined;
  let best: AlignedRect | undefined;
  for (let index = 0; index < hull.length; index++) {
    const a = hull[index] as Vec2;
    const b = hull[(index + 1) % hull.length] as Vec2;
    const candidate = rectForAxis(hull, { x: b.x - a.x, z: b.z - a.z });
    if (!candidate) continue;
    if (!best || candidate.area < best.area - 1e-6) best = candidate;
  }
  return best;
}

function rotateRect(rect: AlignedRect): AlignedRect {
  return {
    centre: rect.centre,
    axis: rect.perpendicular,
    perpendicular: { x: -rect.axis.x, z: -rect.axis.z },
    halfAlong: rect.halfAcross,
    halfAcross: rect.halfAlong,
    area: rect.area,
  };
}

function slopeDirection(bearingDegrees: number): Vec2 {
  const radians = (bearingDegrees * Math.PI) / 180;
  return { x: Math.sin(radians), z: -Math.cos(radians) };
}

/** Ridge runs perpendicular to the direction the roof sheds water toward. */
function ridgeDirection(bearingDegrees: number): Vec2 {
  const radians = (bearingDegrees * Math.PI) / 180;
  return { x: Math.cos(radians), z: Math.sin(radians) };
}

function cross(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;
  return {
    x: aby * acz - abz * acy,
    y: abz * acx - abx * acz,
    z: abx * acy - aby * acx,
  };
}

function lengthOf(vector: Vec3): number {
  return Math.hypot(vector.x, vector.y, vector.z);
}

function upwardFace(a: Vec3, b: Vec3, c: Vec3, kind: RoofFace["kind"]): RoofFace | undefined {
  const normal = cross(a, b, c);
  if (lengthOf(normal) <= 1e-9) return undefined;
  return normal.y >= 0 ? { a, b, c, kind } : { a, b: c, c: b, kind };
}

function outwardFace(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  hint: Vec2,
  kind: RoofFace["kind"],
): RoofFace | undefined {
  const normal = cross(a, b, c);
  if (lengthOf(normal) <= 1e-9) return undefined;
  const dot = normal.x * hint.x + normal.z * hint.z;
  return dot >= 0 ? { a, b, c, kind } : { a, b: c, c: b, kind };
}

function quadUpward(a: Vec3, b: Vec3, c: Vec3, d: Vec3): RoofFace[] {
  const faces: RoofFace[] = [];
  const first = upwardFace(a, b, c, "roof");
  const second = upwardFace(a, c, d, "roof");
  if (first) faces.push(first);
  if (second) faces.push(second);
  return faces;
}

function quadOutward(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  hint: Vec2,
  kind: RoofFace["kind"],
): RoofFace[] {
  const faces: RoofFace[] = [];
  const first = outwardFace(a, b, c, hint, kind);
  const second = outwardFace(a, c, d, hint, kind);
  if (first) faces.push(first);
  if (second) faces.push(second);
  return faces;
}

interface RoofHeights {
  readonly eaveY: number;
  readonly ridgeY: number;
  readonly roofHeight: number;
}

function resolveRoofHeights(
  totalHeight: number,
  requestedRise: number,
  { topY, fitRoof }: ResolvedBuildingHeight,
): RoofHeights | undefined {
  if (fitRoof) return fitRoof(requestedRise);
  const budget = Math.min(totalHeight * MAX_ROOF_HEIGHT_FRACTION, MAX_PITCHED_ROOF_HEIGHT);
  if (budget < MIN_PITCHED_ROOF_HEIGHT) return undefined;
  let roofHeight = Math.min(requestedRise, budget);
  roofHeight = Math.max(roofHeight, Math.min(MIN_PITCHED_ROOF_HEIGHT, budget));
  if (roofHeight >= totalHeight - 0.25) return undefined;
  return { eaveY: topY - roofHeight, ridgeY: topY, roofHeight };
}

function taggedRise(
  tags: Readonly<Record<string, string>>,
  resolved: ResolvedBuildingHeight,
  defaultRise: number,
): number {
  if (resolved.roofHeight > 0) return resolved.roofHeight;
  const roofLevels = parseLevelsTag(tags["roof:levels"]);
  if (roofLevels && tags["roof:height"] === undefined)
    return roofLevels * resolved.district.roofLevelHeight;
  const angle = parseRoofAngle(tags["roof:angle"]);
  if (angle !== undefined)
    return (
      defaultRise *
      (Math.tan((angle * Math.PI) / 180) / Math.tan((DEFAULT_ROOF_PITCH_DEGREES * Math.PI) / 180))
    );
  return defaultRise;
}

/**
 * Plan one simple pitched roof. Returns `undefined` whenever the footprint or tags
 * are outside the supported set; `planHippedRoof` takes the irregular ones.
 *
 * The ridge always sits at `resolved.topY`, so a tagged total height is kept.
 * The walls stop at the returned `eaveY` and the roof occupies the difference.
 */
export function planPitchedRoof(
  footprint: PolygonFootprint,
  normalized: NormalizedFootprint,
  tags: Readonly<Record<string, string>>,
  resolved: ResolvedBuildingHeight,
): PitchedRoofPlan | undefined {
  if (normalized.holes.length > 0) return undefined;

  const taggedShape = parseRoofShape(tags["roof:shape"]);
  if (taggedShape === "flat" || taggedShape === "unsupported") return undefined;

  const ring = normalized.outer;
  if (ring.length < 3) return undefined;
  const minRect = minimumAreaRectangle(ring);
  if (!minRect) return undefined;
  const coverage = normalized.outerArea / minRect.area;
  const rectangleLike = Number.isFinite(coverage) && coverage >= RECTANGLE_COVERAGE;
  const rect = minRect.halfAcross > minRect.halfAlong ? rotateRect(minRect) : minRect;
  const aspect = rect.halfAcross > 0 ? rect.halfAlong / rect.halfAcross : 0;

  let shape: Exclude<RoofShape, "flat">;
  let shapeSource: PitchedRoofPlan["shapeSource"];
  if (taggedShape !== undefined) {
    shape = taggedShape;
    shapeSource = "tag";
  } else if (rectangleLike) {
    shape = aspect >= 1.15 ? "gabled" : "hipped";
    shapeSource = "default";
  } else {
    return undefined;
  }

  const totalHeight = resolved.topY - resolved.baseY;
  if (!(totalHeight > 0.5)) return undefined;

  if (shape === "pyramidal") {
    if (!isConvexRing(ring)) return undefined;
    const centre = footprintCentroid(footprint);
    const rise = taggedRise(
      tags,
      resolved,
      Math.min(rect.halfAlong, rect.halfAcross) *
        Math.tan((DEFAULT_ROOF_PITCH_DEGREES * Math.PI) / 180),
    );
    const heights = resolveRoofHeights(totalHeight, rise, resolved);
    if (!heights) return undefined;
    const apex: Vec3 = { x: centre.x, y: heights.ridgeY, z: centre.z };
    const faces: RoofFace[] = [];
    for (let index = 0; index < ring.length; index++) {
      const a = ring[index] as Vec2;
      const b = ring[(index + 1) % ring.length] as Vec2;
      const face = upwardFace(
        { x: a.x, y: heights.eaveY, z: a.z },
        { x: b.x, y: heights.eaveY, z: b.z },
        apex,
        "roof",
      );
      if (face) faces.push(face);
    }
    if (faces.length < 3) return undefined;
    return {
      shape,
      shapeSource,
      ...heights,
      ridge: { start: centre, end: centre },
      faces,
    };
  }

  if (!rectangleLike) return undefined;

  const direction = parseRoofDirection(tags["roof:direction"]);
  const orientation = parseRoofOrientation(tags["roof:orientation"]);
  let across = orientation === "across";
  if (direction !== undefined) {
    // OSM bearings can be approximate. Pick the closer building axis so the
    // tagged direction doesn't rotate the eaves beyond the footprint bounds.
    const ridge = ridgeDirection(direction);
    const longAlignment = Math.abs(ridge.x * rect.axis.x + ridge.z * rect.axis.z);
    const shortAlignment = Math.abs(
      ridge.x * rect.perpendicular.x + ridge.z * rect.perpendicular.z,
    );
    across = shortAlignment > longAlignment + 1e-9;
  }

  const orientedRect = across ? rotateRect(rect) : rect;
  const { centre, axis, perpendicular, halfAlong, halfAcross } = orientedRect;
  if (halfAlong < 0.5 || halfAcross < 0.5) return undefined;

  const slopeRun = shape === "skillion" ? 2 * halfAcross : halfAcross;
  const rise = taggedRise(
    tags,
    resolved,
    slopeRun * Math.tan((DEFAULT_ROOF_PITCH_DEGREES * Math.PI) / 180),
  );
  const heights = resolveRoofHeights(totalHeight, rise, resolved);
  if (!heights) return undefined;

  const point = (along: number, across: number, y: number): Vec3 => ({
    x: centre.x + axis.x * along + perpendicular.x * across,
    y,
    z: centre.z + axis.z * along + perpendicular.z * across,
  });
  const faces: RoofFace[] = [];
  let ridge: RoofRidge | null = null;

  if (shape === "skillion") {
    const slope = direction !== undefined ? slopeDirection(direction) : perpendicular;
    const lowSign = perpendicular.x * slope.x + perpendicular.z * slope.z >= 0 ? 1 : -1;
    const lowAcross = lowSign * halfAcross;
    const highAcross = -lowAcross;
    const highHint = { x: perpendicular.x * -lowSign, z: perpendicular.z * -lowSign };
    faces.push(
      ...quadUpward(
        point(-halfAlong, highAcross, heights.ridgeY),
        point(halfAlong, highAcross, heights.ridgeY),
        point(halfAlong, lowAcross, heights.eaveY),
        point(-halfAlong, lowAcross, heights.eaveY),
      ),
      ...quadOutward(
        point(-halfAlong, highAcross, heights.eaveY),
        point(halfAlong, highAcross, heights.eaveY),
        point(halfAlong, highAcross, heights.ridgeY),
        point(-halfAlong, highAcross, heights.ridgeY),
        highHint,
        "gable",
      ),
    );
    for (const along of [-halfAlong, halfAlong]) {
      const face = outwardFace(
        point(along, highAcross, heights.eaveY),
        point(along, lowAcross, heights.eaveY),
        point(along, highAcross, heights.ridgeY),
        { x: axis.x * Math.sign(along), z: axis.z * Math.sign(along) },
        "gable",
      );
      if (face) faces.push(face);
    }
    ridge = {
      start: { x: point(-halfAlong, highAcross, 0).x, z: point(-halfAlong, highAcross, 0).z },
      end: { x: point(halfAlong, highAcross, 0).x, z: point(halfAlong, highAcross, 0).z },
    };
  } else if (shape === "gabled") {
    const ridgeStart = point(-halfAlong, 0, heights.ridgeY);
    const ridgeEnd = point(halfAlong, 0, heights.ridgeY);
    faces.push(
      ...quadUpward(
        point(-halfAlong, -halfAcross, heights.eaveY),
        point(halfAlong, -halfAcross, heights.eaveY),
        ridgeEnd,
        ridgeStart,
      ),
      ...quadUpward(
        point(-halfAlong, halfAcross, heights.eaveY),
        point(halfAlong, halfAcross, heights.eaveY),
        ridgeEnd,
        ridgeStart,
      ),
    );
    for (const along of [-halfAlong, halfAlong]) {
      const face = outwardFace(
        point(along, -halfAcross, heights.eaveY),
        point(along, halfAcross, heights.eaveY),
        point(along, 0, heights.ridgeY),
        { x: axis.x * Math.sign(along), z: axis.z * Math.sign(along) },
        "gable",
      );
      if (face) faces.push(face);
    }
    ridge = {
      start: { x: ridgeStart.x, z: ridgeStart.z },
      end: { x: ridgeEnd.x, z: ridgeEnd.z },
    };
  } else {
    // Hipped: all four faces slope up to a possibly shortened ridge.
    const inset = Math.min(halfAcross, halfAlong);
    const ridgeStart = point(-halfAlong + inset, 0, heights.ridgeY);
    const ridgeEnd = point(halfAlong - inset, 0, heights.ridgeY);
    faces.push(
      ...quadUpward(
        point(-halfAlong, -halfAcross, heights.eaveY),
        point(halfAlong, -halfAcross, heights.eaveY),
        ridgeEnd,
        ridgeStart,
      ),
      ...quadUpward(
        point(-halfAlong, halfAcross, heights.eaveY),
        point(halfAlong, halfAcross, heights.eaveY),
        ridgeEnd,
        ridgeStart,
      ),
    );
    for (const along of [-halfAlong, halfAlong]) {
      const face = upwardFace(
        point(along, -halfAcross, heights.eaveY),
        point(along, halfAcross, heights.eaveY),
        along < 0 ? ridgeStart : ridgeEnd,
        "roof",
      );
      if (face) faces.push(face);
    }
    ridge = {
      start: { x: ridgeStart.x, z: ridgeStart.z },
      end: { x: ridgeEnd.x, z: ridgeEnd.z },
    };
  }

  if (faces.length < 2) return undefined;
  return {
    shape,
    shapeSource,
    ...heights,
    ridge,
    faces,
  };
}

/** Below this pitch a full hipped roof reads as flat, so it is cut off level instead. */
const MIN_HIP_PITCH_DEGREES = 14;
const CUT_HIP_PITCH_DEGREES = 24;
const MANSARD_PITCH_DEGREES = 62;
const MANSARD_INSET = 1.7;
/** Without a roof tag, an irregular block this tall is a modern one with a terrace on top. */
const TALLEST_DEFAULT_HIP = 26;
const CURVED = new Set(["dome", "onion", "cone", "round", "crosspitched", "sawtooth"]);

/**
 * Hipped roof over any outline, for the footprints `planPitchedRoof` has no
 * simple shape for: courtyard blocks, L and T plans, crescents. It slopes in
 * from every wall, courtyard walls too. Very deep buildings are levelled off at
 * the height limit. Returns `undefined` when the building should stay flat.
 */
export function planHippedRoof(
  normalized: NormalizedFootprint,
  tags: Readonly<Record<string, string>>,
  resolved: ResolvedBuildingHeight,
): PitchedRoofPlan | undefined {
  const tag = tags["roof:shape"];
  const key = tag === undefined ? "" : normalizeKey(tag);
  const parsed = parseRoofShape(tag);
  if (parsed === "flat" || CURVED.has(key)) return undefined;
  // Shapes outside the vocabulary stay flat, except the steep hip profiles handled below.
  if (parsed === "unsupported" && key !== "mansard" && key !== "gambrel") return undefined;
  const totalHeight = resolved.topY - resolved.baseY;
  if (
    !(totalHeight > 0.5) ||
    (key === "" && !resolved.fitRoof && resolved.height > TALLEST_DEFAULT_HIP)
  )
    return undefined;
  const { outer, holes } = normalized;
  const slopeOf = (degrees: number) => Math.tan((degrees * Math.PI) / 180);
  let skeleton: RoofSkeleton | undefined = roofSkeleton(outer, holes);
  if (!skeleton || skeleton.depth < 0.3) return undefined;
  const rise = taggedRise(tags, resolved, skeleton.depth * slopeOf(DEFAULT_ROOF_PITCH_DEGREES));
  const heights = resolveRoofHeights(totalHeight, rise, resolved);
  if (!heights) return undefined;

  const mansard = key === "mansard" || key === "gambrel";
  const pitch = mansard ? MANSARD_PITCH_DEGREES : CUT_HIP_PITCH_DEGREES;
  if (mansard || heights.roofHeight < skeleton.depth * slopeOf(MIN_HIP_PITCH_DEGREES)) {
    const inset = mansard
      ? Math.min(MANSARD_INSET, heights.roofHeight / slopeOf(pitch))
      : heights.roofHeight / slopeOf(pitch);
    if (inset < skeleton.depth) skeleton = roofSkeleton(outer, holes, inset);
    if (!skeleton) return undefined;
  }
  const slope = heights.roofHeight / skeleton.depth;
  const lift = ({ x, z, inset }: Vec2 & { readonly inset: number }): Vec3 => ({
    x,
    y: heights.eaveY + inset * slope,
    z,
  });
  const faces: RoofFace[] = [];
  const add = (a: Vec3, b: Vec3, c: Vec3) => {
    const face = upwardFace(a, b, c, "roof");
    if (face) faces.push(face);
  };
  for (const polygon of skeleton.slopes)
    for (const [a, b, c] of triangulate(polygon)) add(lift(a), lift(b), lift(c));
  for (const [a, b, c] of skeleton.top) add(lift(a), lift(b), lift(c));
  return {
    shape: "hipped",
    shapeSource: tag === undefined ? "default" : "tag",
    ...heights,
    ridge: null,
    faces,
  };
}

/** The part of a roof inside one tile. Cuts at the same line from both sides, so parts meet. */
export function clipRoofFaces(faces: readonly RoofFace[], bounds: BoundsXZ): RoofFace[] {
  const planes: readonly ((point: Vec3) => number)[] = [
    (point) => point.x - bounds.minX,
    (point) => bounds.maxX - point.x,
    (point) => point.z - bounds.minZ,
    (point) => bounds.maxZ - point.z,
  ];
  const result: RoofFace[] = [];
  for (const face of faces) {
    let ring: Vec3[] = [face.a, face.b, face.c];
    if (ring.every((point) => planes.every((inside) => inside(point) >= 0))) {
      result.push(face);
      continue;
    }
    for (const inside of planes) {
      const next: Vec3[] = [];
      const keep = (point: Vec3) => {
        const previous = next.at(-1);
        if (
          previous &&
          Math.abs(previous.x - point.x) <= 1e-9 &&
          Math.abs(previous.y - point.y) <= 1e-9 &&
          Math.abs(previous.z - point.z) <= 1e-9
        )
          return;
        next.push(point);
      };
      ring.forEach((a, index) => {
        const b = ring[(index + 1) % ring.length]!;
        const from = inside(a);
        const to = inside(b);
        if (from >= 0) keep(a);
        if (from >= 0 !== to >= 0) {
          const t = from / (from - to);
          keep({
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            z: a.z + (b.z - a.z) * t,
          });
        }
      });
      if (next.length > 1) {
        const first = next[0]!;
        const last = next.at(-1)!;
        if (
          Math.abs(first.x - last.x) <= 1e-9 &&
          Math.abs(first.y - last.y) <= 1e-9 &&
          Math.abs(first.z - last.z) <= 1e-9
        )
          next.pop();
      }
      ring = next;
    }
    const distinct = (a: Vec3, b: Vec3, c: Vec3) => {
      const ux = b.x - a.x;
      const uy = b.y - a.y;
      const uz = b.z - a.z;
      const vx = c.x - a.x;
      const vy = c.y - a.y;
      const vz = c.z - a.z;
      const crossX = uy * vz - uz * vy;
      const crossY = uz * vx - ux * vz;
      const crossZ = ux * vy - uy * vx;
      return crossX * crossX + crossY * crossY + crossZ * crossZ > 1e-18;
    };
    for (let index = 2; index < ring.length; index++) {
      const a = ring[0]!;
      const b = ring[index - 1]!;
      const c = ring[index]!;
      if (distinct(a, b, c)) result.push({ a, b, c, kind: face.kind });
    }
  }
  return result;
}

/** Debug helper: horizontal footprint area covered by a plan's roof triangles. */
export function roofPlanArea(plan: PitchedRoofPlan): number {
  let area = 0;
  for (const face of plan.faces) {
    if (face.kind !== "roof") continue;
    area +=
      Math.abs(
        (face.b.x - face.a.x) * (face.c.z - face.a.z) -
          (face.b.z - face.a.z) * (face.c.x - face.a.x),
      ) / 2;
  }
  return area;
}

/** Exposed for tests: validate the rectangle heuristic without a full plan. */
export function footprintRectangleCoverage(outer: readonly Vec2[]): number | undefined {
  if (outer.length < 3) return undefined;
  const rect = minimumAreaRectangle(outer);
  if (!rect) return undefined;
  return ringArea(outer) / rect.area;
}

/** Height of a roof plan over one point, or undefined outside it. */
export function roofHeightAt(faces: readonly RoofFace[], x: number, z: number): number | undefined {
  for (const { a, b, c, kind } of faces) {
    if (kind !== "roof") continue;
    const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (Math.abs(area) < 1e-9) continue;
    const v = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / area;
    const w = ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / area;
    if (v >= -1e-6 && w >= -1e-6 && v + w <= 1 + 1e-6)
      return a.y + v * (b.y - a.y) + w * (c.y - a.y);
  }
  return undefined;
}
