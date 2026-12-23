import type { RoadEdge, Vec2, Vec3 } from "../../contracts";
import type { DirectionalLaneCounts, TrafficDirection } from "./types";

const EPSILON = 1e-9;

export interface LanePath {
  readonly edgeId: string;
  readonly direction: TrafficDirection;
  readonly lane: number;
  readonly laneCount: number;
  readonly offsetM: number;
  /** Lane centreline in travel order, with offset signed relative to the right of travel. */
  readonly points: readonly Vec3[];
  readonly cumulativeM: readonly number[];
  readonly lengthM: number;
}

function validSplit(
  edge: RoadEdge,
  mapped?: DirectionalLaneCounts,
): mapped is DirectionalLaneCounts {
  return (
    edge.oneway === "both" &&
    mapped !== undefined &&
    Number.isInteger(mapped.forward) &&
    Number.isInteger(mapped.reverse) &&
    mapped.forward > 0 &&
    mapped.reverse > 0 &&
    mapped.forward + mapped.reverse === edge.lanes
  );
}

/** Lanes available in one travel direction, from the mapped split or marked-lane count. */
export function laneCountFor(
  edge: RoadEdge,
  direction: TrafficDirection,
  mapped?: DirectionalLaneCounts,
): number {
  if (validSplit(edge, mapped)) return mapped[direction];
  const marked = Math.max(0, Math.floor(edge.lanes));
  if (edge.oneway === "forward") return direction === "forward" ? Math.max(1, marked) : 0;
  if (edge.oneway === "reverse") return direction === "reverse" ? Math.max(1, marked) : 0;
  if (marked <= 1) return 1;
  const forward = Math.ceil(marked / 2);
  return direction === "forward" ? forward : marked - forward;
}

/**
 * Signed lane centre offset from the edge centreline in travel coordinates.
 * A mapped split positions the divider between opposing lane groups within the
 * full carriageway. One-way roads centre all their lanes on the centreline.
 */
export function laneOffsetFor(
  edge: RoadEdge,
  direction: TrafficDirection,
  lane: number,
  laneWidthM: number,
  mapped?: DirectionalLaneCounts,
): number {
  const count = laneCountFor(edge, direction, mapped);
  if (count <= 0) return 0;
  const index = Math.min(count - 1, Math.max(0, Math.floor(lane)));
  if (validSplit(edge, mapped)) {
    const opposingCount = direction === "forward" ? mapped.reverse : mapped.forward;
    const dividerOffset = (opposingCount - (mapped.forward + mapped.reverse) / 2) * laneWidthM;
    return dividerOffset + (index + 0.5) * laneWidthM;
  }
  if (edge.oneway === "both") return (index + 0.5) * laneWidthM;
  return (index + 0.5 - count / 2) * laneWidthM;
}

function rightNormal(points: readonly Vec3[], index: number): Vec2 {
  const previous = points[Math.max(0, index - 1)];
  const next = points[Math.min(points.length - 1, index + 1)];
  if (!previous || !next) return { x: 0, z: 0 };
  const dx = next.x - previous.x;
  const dz = next.z - previous.z;
  const length = Math.hypot(dx, dz);
  if (length < EPSILON) return { x: 0, z: 0 };
  return { x: -dz / length, z: dx / length };
}

function travelPoints(edge: RoadEdge, direction: TrafficDirection): readonly Vec3[] {
  if (direction === "forward") return edge.points;
  return [...edge.points].reverse();
}

/**
 * Builds the offset centreline a car follows for one lane. The normal points to
 * the right of travel, so both directions share the same physical carriageway.
 */
export function createLanePath(
  edge: RoadEdge,
  direction: TrafficDirection,
  lane: number,
  laneWidthM: number,
  mapped?: DirectionalLaneCounts,
): LanePath {
  const source = travelPoints(edge, direction);
  const offset = laneOffsetFor(edge, direction, lane, laneWidthM, mapped);
  const points: Vec3[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const point = source[index];
    if (!point) continue;
    const normal = rightNormal(source, index);
    points.push({
      x: point.x + normal.x * offset,
      y: point.y,
      z: point.z + normal.z * offset,
    });
  }
  if (points.length < 2) {
    const first = points[0] ?? { x: 0, y: 0, z: 0 };
    points.push({ x: first.x, y: first.y, z: first.z });
  }

  const cumulativeM: number[] = [0];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (!previous || !current) continue;
    cumulativeM.push(
      (cumulativeM[index - 1] ?? 0) + Math.hypot(current.x - previous.x, current.z - previous.z),
    );
  }

  return {
    edgeId: edge.id,
    direction,
    lane: Math.max(0, Math.floor(lane)),
    laneCount: laneCountFor(edge, direction, mapped),
    offsetM: offset,
    points,
    cumulativeM,
    lengthM: cumulativeM[cumulativeM.length - 1] ?? 0,
  };
}

export interface LaneSample {
  readonly position: Vec3;
  readonly heading: number;
}

export interface MutableLaneSample {
  readonly position: { x: number; y: number; z: number };
  heading: number;
}

/** Point and contract heading (zero faces -Z) at a distance along the lane, into `out`. */
export function sampleLaneInto(
  path: LanePath,
  distanceM: number,
  out: MutableLaneSample,
): MutableLaneSample {
  const first = path.points[0];
  if (path.lengthM <= EPSILON || path.points.length < 2 || !first) {
    out.position.x = first?.x ?? 0;
    out.position.y = first?.y ?? 0;
    out.position.z = first?.z ?? 0;
    out.heading = 0;
    return out;
  }
  const distance = Math.min(path.lengthM, Math.max(0, distanceM));
  let segment = 0;
  while (segment < path.cumulativeM.length - 2 && (path.cumulativeM[segment + 1] ?? 0) < distance) {
    segment += 1;
  }
  const start = path.points[segment];
  const end = path.points[segment + 1];
  const startDistance = path.cumulativeM[segment] ?? 0;
  const endDistance = path.cumulativeM[segment + 1] ?? startDistance;
  if (!start || !end) {
    out.position.x = first.x;
    out.position.y = first.y;
    out.position.z = first.z;
    out.heading = 0;
    return out;
  }
  const span = endDistance - startDistance;
  const t = span > EPSILON ? Math.min(1, Math.max(0, (distance - startDistance) / span)) : 0;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  out.position.x = start.x + dx * t;
  out.position.y = start.y + (end.y - start.y) * t;
  out.position.z = start.z + dz * t;
  out.heading = Math.atan2(-dx, -dz);
  return out;
}

/** Point and contract heading (zero faces -Z) at a distance along the lane. */
export function sampleLane(path: LanePath, distanceM: number): LaneSample {
  const out = { position: { x: 0, y: 0, z: 0 }, heading: 0 };
  sampleLaneInto(path, distanceM, out);
  return out;
}

/** Squared distance from a point to the lane centreline at `distanceM`, without allocating. */
export function laneDistanceSq(path: LanePath, distanceM: number, x: number, z: number): number {
  const first = path.points[0];
  if (path.lengthM <= EPSILON || path.points.length < 2 || !first) {
    const dx = x - (first?.x ?? 0);
    const dz = z - (first?.z ?? 0);
    return dx * dx + dz * dz;
  }
  const distance = Math.min(path.lengthM, Math.max(0, distanceM));
  let segment = 0;
  while (segment < path.cumulativeM.length - 2 && (path.cumulativeM[segment + 1] ?? 0) < distance) {
    segment += 1;
  }
  const start = path.points[segment];
  const end = path.points[segment + 1];
  const startDistance = path.cumulativeM[segment] ?? 0;
  const endDistance = path.cumulativeM[segment + 1] ?? startDistance;
  if (!start || !end) {
    const dx = x - first.x;
    const dz = z - first.z;
    return dx * dx + dz * dz;
  }
  const span = endDistance - startDistance;
  const t = span > EPSILON ? Math.min(1, Math.max(0, (distance - startDistance) / span)) : 0;
  const px = start.x + (end.x - start.x) * t;
  const pz = start.z + (end.z - start.z) * t;
  const dx = x - px;
  const dz = z - pz;
  return dx * dx + dz * dz;
}

export interface LaneProjection {
  /** Distance along the lane of the closest point, in metres. */
  readonly distanceM: number;
  /** Signed offset to the right of travel; positive means right of the lane centre. */
  readonly lateralM: number;
}

export interface MutableLaneProjection {
  distanceM: number;
  lateralM: number;
}

/** Closest-point projection in XZ, used to recover route progress from the vehicle state. */
export function projectOnLane(path: LanePath, position: Vec2): LaneProjection {
  const out = { distanceM: 0, lateralM: 0 };
  projectOnLaneInto(path, position, out);
  return out;
}

/** Closest-point projection in XZ into `out`, without allocating. */
export function projectOnLaneInto(
  path: LanePath,
  position: Vec2,
  out: MutableLaneProjection,
): MutableLaneProjection {
  let bestDistanceSq = Number.POSITIVE_INFINITY;
  let bestDistance = 0;
  let bestLateral = 0;
  for (let index = 0; index < path.points.length - 1; index += 1) {
    const start = path.points[index];
    const end = path.points[index + 1];
    if (!start || !end) continue;
    const vx = end.x - start.x;
    const vz = end.z - start.z;
    const lengthSq = vx * vx + vz * vz;
    if (lengthSq < EPSILON) continue;
    const t = Math.min(
      1,
      Math.max(0, ((position.x - start.x) * vx + (position.z - start.z) * vz) / lengthSq),
    );
    const x = start.x + vx * t;
    const z = start.z + vz * t;
    const dx = position.x - x;
    const dz = position.z - z;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq >= bestDistanceSq) continue;
    const length = Math.sqrt(lengthSq);
    bestDistanceSq = distanceSq;
    bestDistance = (path.cumulativeM[index] ?? 0) + length * t;
    bestLateral = (-vz / length) * dx + (vx / length) * dz;
  }
  if (!Number.isFinite(bestDistanceSq)) {
    out.distanceM = 0;
    out.lateralM = 0;
    return out;
  }
  out.distanceM = bestDistance;
  out.lateralM = bestLateral;
  return out;
}

export function laneKey(edgeId: string, direction: TrafficDirection, lane: number): string {
  return `${edgeId}|${direction}|${lane}`;
}
