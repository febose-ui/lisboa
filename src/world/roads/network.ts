import type { RoadClass, RoadEdge, TravelDirection, Vec2, Vec3 } from "../../contracts";
import { isRoadworksDeck } from "../terrain/roadworks";
import type { RoadProfile } from "./profile";

/**
 * The extract stores every street as two-point segments. Meshing those one by
 * one leaves a wedge at each bend and no junctions at all, so this module joins
 * them back into streets and works out where the streets have to stop to leave
 * room for a junction.
 */

/** Pavements and carriageways overlap freely; only like joins like. */
export type StreetFamily = "drive" | "foot";

export interface Street {
  readonly id: string;
  /** Every source segment, in order along the street. */
  readonly members: readonly RoadEdge[];
  readonly points: readonly Vec3[];
  readonly class: RoadClass;
  readonly family: StreetFamily;
  readonly profile: RoadProfile;
  readonly oneway: TravelDirection;
  readonly bridge: boolean;
  /** Deck or ramp: heights come from the data, not from the terrain. */
  readonly elevated: boolean;
  readonly sourceWay: string | undefined;
  readonly startNode: string;
  readonly endNode: string;
  readonly length: number;
}

export type StreetEnd = "start" | "end";

export interface JunctionArm {
  readonly street: Street;
  readonly end: StreetEnd;
  /** Unit direction leading away from the junction. */
  readonly direction: Vec2;
  readonly angle: number;
  readonly half: number;
  /** Distance from the node at which the street's own ribbon begins. */
  trim: number;
}

/** The gap between two neighbouring arms, going round by increasing angle. */
export interface JunctionCorner {
  readonly from: number;
  readonly to: number;
  /** Where the two kerb lines would meet; absent when a straight join is better. */
  readonly control: Vec2 | undefined;
}

export interface StreetJunction {
  readonly nodeId: string;
  readonly position: Vec3;
  readonly family: StreetFamily;
  readonly arms: readonly JunctionArm[];
  readonly corners: readonly JunctionCorner[];
}

/** Two streets that only change width or type: they share one cross-section. */
export interface StreetSeam {
  readonly street: Street;
  readonly end: StreetEnd;
  /** Direction along the street, averaged with its neighbour. */
  readonly tangent: Vec2;
  /** The street it continues as. */
  readonly other: Street;
  /** Full width where the two streets meet, when they differ. */
  readonly width?: number;
  /** Distance over which the width blends to that value from this street's own. */
  readonly taper?: number;
}

export interface StreetNetwork {
  readonly streets: readonly Street[];
  readonly junctions: readonly StreetJunction[];
  readonly seams: readonly StreetSeam[];
}

const MAX_TRIM = 12;

export function familyOf(roadClass: RoadClass): StreetFamily {
  return roadClass === "path" || roadClass === "pedestrian" ? "foot" : "drive";
}

export function isElevated(edge: RoadEdge): boolean {
  return edge.bridge || edge.id.startsWith("ramp:") || isRoadworksDeck(edge);
}

export function sourceWayOf(edge: RoadEdge): string | undefined {
  return /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
}

function reversed(direction: TravelDirection): TravelDirection {
  if (direction === "forward") return "reverse";
  if (direction === "reverse") return "forward";
  return direction;
}

interface Piece {
  readonly edge: RoadEdge;
  readonly profile: RoadProfile;
  readonly family: StreetFamily;
  /** Extra attribute that must match along one street. */
  readonly key: string;
}

function compatible(a: Piece, b: Piece, node: string): boolean {
  if (a.key !== b.key || a.edge.class !== b.edge.class) return false;
  if (a.edge.bridge !== b.edge.bridge) return false;
  if (a.profile.laneCount !== b.profile.laneCount) return false;
  if (Math.abs(a.profile.width - b.profile.width) > 0.05) return false;
  const elevated = isElevated(a.edge);
  if (elevated !== isElevated(b.edge)) return false;
  if (isRoadworksDeck(a.edge) !== isRoadworksDeck(b.edge)) return false;
  // Colliders and lane rules are looked up by way on decks.
  if (elevated && sourceWayOf(a.edge) !== sourceWayOf(b.edge)) return false;
  const towards = a.edge.to === node ? a.edge.oneway : reversed(a.edge.oneway);
  const away = b.edge.from === node ? b.edge.oneway : reversed(b.edge.oneway);
  return towards === away;
}

function lengthOf(points: readonly Vec3[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

function approachLength(street: Street, end: StreetEnd, maximum: number): number {
  const limit = Math.min(street.length * 0.45, maximum);
  let distance = 0;
  for (const edge of end === "start" ? street.members : [...street.members].reverse()) {
    distance += lengthOf(edge.points);
    if (distance >= limit) return limit;
    if (edge.from.startsWith("seam:") || edge.to.startsWith("seam:")) return distance;
  }
  return limit;
}

/** Point reached after walking `distance` in from one end. */
function walk(points: readonly Vec3[], end: StreetEnd, distance: number): Vec3 {
  const ordered = end === "start" ? points : [...points].reverse();
  let left = distance;
  for (let index = 1; index < ordered.length; index += 1) {
    const a = ordered[index - 1]!;
    const b = ordered[index]!;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    if (span >= left && span > 1e-6) {
      const t = left / span;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    left -= span;
  }
  return ordered[ordered.length - 1]!;
}

function directionFrom(points: readonly Vec3[], end: StreetEnd, reach: number): Vec2 {
  const origin = end === "start" ? points[0]! : points[points.length - 1]!;
  const ahead = walk(points, end, reach);
  const x = ahead.x - origin.x;
  const z = ahead.z - origin.z;
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
}

function joinStreets(pieces: readonly Piece[]): Street[] {
  const incident = new Map<string, Piece[]>();
  for (const piece of pieces) {
    for (const node of new Set([piece.edge.from, piece.edge.to])) {
      const key = `${piece.family}|${node}`;
      const list = incident.get(key);
      if (list) list.push(piece);
      else incident.set(key, [piece]);
    }
  }
  const used = new Set<Piece>();
  const next = (piece: Piece, node: string): Piece | undefined => {
    const list = incident.get(`${piece.family}|${node}`);
    if (list?.length !== 2) return undefined;
    const other = list[0] === piece ? list[1]! : list[0]!;
    return !used.has(other) && compatible(piece, other, node) ? other : undefined;
  };

  const streets: Street[] = [];
  for (const seed of pieces) {
    if (used.has(seed)) continue;
    used.add(seed);
    const members = [seed.edge];
    let points = [...seed.edge.points];
    let startNode = seed.edge.from;
    let endNode = seed.edge.to;
    for (let piece: Piece | undefined = seed; (piece = next(piece, endNode));) {
      used.add(piece);
      const forward = piece.edge.from === endNode;
      const added = forward ? piece.edge.points : [...piece.edge.points].reverse();
      points.push(...added.slice(1));
      members.push(piece.edge);
      endNode = forward ? piece.edge.to : piece.edge.from;
    }
    for (let piece: Piece | undefined = seed; (piece = next(piece, startNode));) {
      used.add(piece);
      const forward = piece.edge.to === startNode;
      const added = forward ? piece.edge.points : [...piece.edge.points].reverse();
      points = [...added.slice(0, -1), ...points];
      members.unshift(piece.edge);
      startNode = forward ? piece.edge.from : piece.edge.to;
    }
    streets.push({
      id: seed.edge.id,
      members,
      points,
      class: seed.edge.class,
      family: seed.family,
      profile: seed.profile,
      oneway: seed.edge.oneway,
      bridge: seed.edge.bridge,
      elevated: isElevated(seed.edge),
      sourceWay: sourceWayOf(seed.edge),
      startNode,
      endNode,
      length: lengthOf(points),
    });
  }
  return streets;
}

function shapeJunction(
  nodeId: string,
  family: StreetFamily,
  ends: readonly { street: Street; end: StreetEnd }[],
): StreetJunction {
  const first = ends[0]!;
  const points = first.street.points;
  const position = first.end === "start" ? points[0]! : points[points.length - 1]!;
  const arms: JunctionArm[] = ends
    .map(({ street, end }) => {
      const half = street.profile.width / 2;
      const reach = Math.min(street.length * 0.5, Math.max(5, half * 1.6));
      const direction = directionFrom(street.points, end, reach);
      return {
        street,
        end,
        direction,
        angle: Math.atan2(direction.z, direction.x),
        half,
        trim: 0,
      };
    })
    .sort((a, b) => a.angle - b.angle);

  const fillet = family === "drive" ? 3 : 0.4;
  const meetings: { a: JunctionArm; b: JunctionArm; reachA: number; reachB: number }[] = [];
  arms.forEach((a, index) => {
    const b = arms[(index + 1) % arms.length]!;
    let gap = b.angle - a.angle;
    if (gap <= 0) gap += Math.PI * 2;
    const sine = Math.sin(gap);
    const cosine = Math.cos(gap);
    let reachA = Number.NaN;
    let reachB = Number.NaN;
    if (Math.abs(sine) > 0.06) {
      reachA = (b.half + a.half * cosine) / sine;
      reachB = (a.half + b.half * cosine) / sine;
    }
    meetings.push({ a, b, reachA, reachB });
    if (!(gap < Math.PI * 0.95)) return;
    // Side roads get a wider turn than slight bends need.
    const turn = fillet * Math.min(1, Math.max(0.15, sine));
    if (Number.isFinite(reachA)) {
      a.trim = Math.max(a.trim, reachA + turn);
      b.trim = Math.max(b.trim, reachB + turn);
    } else if (gap < 1) {
      a.trim = b.trim = MAX_TRIM;
    }
  });
  const throat = Math.min(...arms.map(({ half }) => half));
  for (const arm of arms) {
    const wanted = arm.trim || Math.min(1, arm.half);
    const approach = approachLength(arm.street, arm.end, MAX_TRIM);
    arm.trim = Math.min(wanted, approach < throat ? MAX_TRIM : approach, arm.street.length * 0.45);
  }

  const corners = meetings.map(({ a, b, reachA, reachB }) => {
    const limit = Math.max(a.half, b.half) * 1.6;
    const usable =
      Number.isFinite(reachA) &&
      reachA <= a.trim + 1e-6 &&
      reachB <= b.trim + 1e-6 &&
      reachA > -limit &&
      reachB > -limit;
    return {
      from: arms.indexOf(a),
      to: arms.indexOf(b),
      control: usable
        ? {
            x: position.x - a.direction.z * a.half + a.direction.x * reachA,
            z: position.z + a.direction.x * a.half + a.direction.z * reachA,
          }
        : undefined,
    };
  });
  return { nodeId, position, family, arms, corners };
}

export function buildStreetNetwork(
  edges: readonly RoadEdge[],
  profileOf: (edge: RoadEdge) => RoadProfile,
  keyOf: (edge: RoadEdge) => string = () => "",
): StreetNetwork {
  const pieces = edges
    .filter((edge) => edge.points.length > 1 && lengthOf(edge.points) > 1e-3)
    .map((edge) => ({
      edge,
      profile: profileOf(edge),
      family: familyOf(edge.class),
      key: keyOf(edge),
    }));
  const streets = joinStreets(pieces);

  const ends = new Map<string, { street: Street; end: StreetEnd }[]>();
  const add = (street: Street, end: StreetEnd, node: string) => {
    const key = `${street.family}|${node}`;
    const list = ends.get(key);
    if (list) list.push({ street, end });
    else ends.set(key, [{ street, end }]);
  };
  for (const street of streets) {
    add(street, "start", street.startNode);
    add(street, "end", street.endNode);
  }

  const junctions: StreetJunction[] = [];
  const seams: StreetSeam[] = [];
  for (const [key, list] of ends) {
    if (list.length < 2) continue;
    const [family, ...rest] = key.split("|") as [StreetFamily, ...string[]];
    const [a, b] = list;
    if (list.length === 2 && a && b) {
      const into = directionFrom(a.street.points, a.end, 3);
      const out = directionFrom(b.street.points, b.end, 3);
      const x = out.x - into.x;
      const z = out.z - into.z;
      const length = Math.hypot(x, z);
      const change = Math.abs(a.street.profile.width - b.street.profile.width);
      // Nearly straight on, a new width is a taper. Round a corner it needs a junction.
      if (change < 0.3 || a.street.elevated || b.street.elevated || length > 1.7) {
        if (length > 0.5) {
          // `x, z` runs out of a and into b; flip it to follow each street.
          const flow = { x: x / length, z: z / length };
          const back = { x: -flow.x, z: -flow.z };
          const blend = change > 0.05 && !a.street.elevated && !b.street.elevated;
          const reach = Math.max(12, change * 6);
          const intoLength = blend ? approachLength(a.street, a.end, reach) : 0;
          const outLength = blend ? approachLength(b.street, b.end, reach) : 0;
          const width = blend
            ? (a.street.profile.width * outLength + b.street.profile.width * intoLength) /
              (intoLength + outLength)
            : undefined;
          seams.push({
            ...a,
            tangent: a.end === "end" ? flow : back,
            other: b.street,
            ...(blend ? { width, taper: intoLength } : {}),
          });
          seams.push({
            ...b,
            tangent: b.end === "start" ? flow : back,
            other: a.street,
            ...(blend ? { width, taper: outLength } : {}),
          });
        }
        continue;
      }
    }
    junctions.push(shapeJunction(rest.join("|"), family, list));
  }
  return { streets, junctions, seams };
}

/** Rounds bends in a street that is free to follow the ground. */
export function softenBends(points: readonly Vec3[], radius = 3): Vec3[] {
  if (points.length < 3) return [...points];
  const result: Vec3[] = [points[0]!];
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1]!;
    const here = points[index]!;
    const after = points[index + 1]!;
    const inX = here.x - before.x;
    const inZ = here.z - before.z;
    const outX = after.x - here.x;
    const outZ = after.z - here.z;
    const inLength = Math.hypot(inX, inZ);
    const outLength = Math.hypot(outX, outZ);
    if (inLength < 1e-6 || outLength < 1e-6) continue;
    const cosine = (inX * outX + inZ * outZ) / (inLength * outLength);
    if (cosine > 0.985) {
      result.push(here);
      continue;
    }
    const reach = Math.min(radius, inLength * 0.45, outLength * 0.45);
    const mix = (a: Vec3, b: Vec3, t: number): Vec3 => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    });
    const enter = mix(here, before, reach / inLength);
    const leave = mix(here, after, reach / outLength);
    const steps = cosine > 0.9 ? 1 : 3;
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      result.push(mix(mix(enter, here, t), mix(here, leave, t), t));
    }
  }
  result.push(points[points.length - 1]!);
  return result;
}

export interface RailSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly distance: number;
  /** Sideways step for one metre of offset, stretched to keep the width in bends. */
  readonly sideX: number;
  readonly sideZ: number;
}

/** Resamples a centre line, keeping every vertex, between two distances. */
export function createRail(
  points: readonly Vec3[],
  step: number,
  from: number,
  to: number,
  startTangent?: Vec2,
  endTangent?: Vec2,
): RailSample[] {
  const raw: { x: number; y: number; z: number; distance: number }[] = [];
  const push = (x: number, y: number, z: number, distance: number) => {
    const last = raw[raw.length - 1];
    if (last && distance - last.distance < 1e-6) return;
    raw.push({ x, y, z, distance });
  };
  let travelled = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    if (span < 1e-6) continue;
    const low = Math.max(from, travelled);
    const high = Math.min(to, travelled + span);
    if (high > low) {
      const parts = Math.max(1, Math.ceil((high - low) / step));
      for (let part = 0; part <= parts; part += 1) {
        const distance = low + ((high - low) * part) / parts;
        const t = (distance - travelled) / span;
        push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, distance);
      }
    }
    travelled += span;
  }
  return raw.map((point, index) => {
    const before = raw[index - 1];
    const after = raw[index + 1];
    const unit = (a: Vec2, b: Vec2): Vec2 => {
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
    };
    const incoming = before ? unit(before, point) : after ? unit(point, after) : { x: 0, z: 1 };
    const outgoing = after ? unit(point, after) : incoming;
    let tangent = { x: incoming.x + outgoing.x, z: incoming.z + outgoing.z };
    if (index === 0 && startTangent) tangent = startTangent;
    if (index === raw.length - 1 && endTangent) tangent = endTangent;
    const length = Math.hypot(tangent.x, tangent.z) || 1;
    tangent = { x: tangent.x / length, z: tangent.z / length };
    const along = Math.max(0.6, Math.abs(tangent.x * outgoing.x + tangent.z * outgoing.z));
    return {
      ...point,
      sideX: -tangent.z / along,
      sideZ: tangent.x / along,
    };
  });
}
