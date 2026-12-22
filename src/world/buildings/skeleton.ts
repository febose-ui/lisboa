import { ShapeUtils, Vector2 } from "three";
import type { Vec2 } from "../../contracts";

/**
 * Hipped roofs for any outline, courtyards included. Every wall's eave moves
 * inward at the same speed; the lines its corners trace are the hips, valleys
 * and ridges (the "straight skeleton" of the footprint). `inset` is the distance
 * moved, so a roof height is `inset * slope`.
 */
export interface SkeletonPoint extends Vec2 {
  readonly inset: number;
}

export interface RoofSkeleton {
  /** One polygon or more per wall, rising from its eave. */
  readonly slopes: readonly (readonly SkeletonPoint[])[];
  /** What is left level in the middle when the roof is cut off at `limit`. */
  readonly top: readonly (readonly [SkeletonPoint, SkeletonPoint, SkeletonPoint])[];
  /** Largest distance from any wall; the ridge is here. */
  readonly depth: number;
}

const EPS = 1e-6;

interface Side {
  readonly dx: number;
  readonly dz: number;
  /** Unit normal, pointing into the building. */
  readonly nx: number;
  readonly nz: number;
}

/** The part of one eave that is still moving. */
interface Front {
  readonly side: Side;
  /** Path of its start and end corners so far. */
  readonly left: SkeletonPoint[];
  readonly right: SkeletonPoint[];
}

/** A front and the corner at its start. */
interface Corner {
  front: Front;
  x: number;
  z: number;
  vx: number;
  vz: number;
  reflex: boolean;
  /** Absolute inset at which this reflex corner runs into another wall, and that wall. */
  hit: number;
  struck?: Corner;
  /** What the last prediction was made from; a change makes it stale. */
  seenVx: number;
  seenVz: number;
  seenNext?: Corner;
  fresh: boolean;
}

type Loop = Corner[];

function doubleArea(ring: readonly Vec2[]): number {
  let area = 0;
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length]!;
    area += a.x * b.z - b.x * a.z;
  });
  return area;
}

/** Drops repeated and in-line points, and turns the ring the requested way. */
function tidy(ring: readonly Vec2[], positive: boolean): Vec2[] {
  const points = doubleArea(ring) > 0 === positive ? [...ring] : [...ring].reverse();
  for (let index = 0; points.length > 3 && index < points.length;) {
    const a = points[(index + points.length - 1) % points.length]!;
    const b = points[index]!;
    const c = points[(index + 1) % points.length]!;
    const length = Math.hypot(c.x - a.x, c.z - a.z);
    const off = Math.abs((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x));
    const near = Math.min(Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(c.x - b.x, c.z - b.z));
    if (near < 0.01 || (length > 0.01 && off / length < 0.01)) {
      points.splice(index, 1);
      index = Math.max(0, index - 1);
    } else index++;
  }
  return points;
}

/** Undefined when the outline is too tangled to roof; the caller keeps a flat one. */
export function roofSkeleton(
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
  limit = Infinity,
): RoofSkeleton | undefined {
  const slopes: SkeletonPoint[][] = [];
  const top: [SkeletonPoint, SkeletonPoint, SkeletonPoint][] = [];
  let loops: Loop[] = [];
  let inset = 0;
  let budget = 60;

  const aim = (loop: Loop, index: number): boolean => {
    const corner = loop[index]!;
    const a = loop[(index + loop.length - 1) % loop.length]!.front.side;
    const b = corner.front.side;
    const facing = 1 + a.nx * b.nx + a.nz * b.nz;
    corner.reflex = a.dx * b.dz - a.dz * b.dx < -1e-4;
    if (facing < 1e-5) return false;
    corner.vx = (a.nx + b.nx) / facing;
    corner.vz = (a.nz + b.nz) / facing;
    return true;
  };
  const here = (x: number, z: number): SkeletonPoint => ({ x, z, inset });
  /** Finishes a front; what it swept is one piece of roof. */
  const finish = ({ left, right }: Front) => {
    const ring = [left[0]!, ...right, ...left.slice(1).reverse()];
    const clean = ring.filter((point, index) => {
      const previous = ring[(index + ring.length - 1) % ring.length]!;
      return Math.hypot(point.x - previous.x, point.z - previous.z) > 1e-5;
    });
    if (clean.length >= 3) slopes.push(clean);
  };
  /** Stops every front of a loop that has shrunk to a ridge or a point. */
  const retire = (loop: Loop) => {
    loop.forEach((corner, index) => {
      const next = loop[(index + 1) % loop.length]!;
      corner.front.left.push(here(corner.x, corner.z));
      corner.front.right.push(here(next.x, next.z));
      finish(corner.front);
    });
  };

  /** Removes the front starting at `index`; its two corners become one at (x, z). */
  const collapse = (loop: Loop, index: number, x: number, z: number) => {
    const { front } = loop[index]!;
    const next = loop[(index + 1) % loop.length]!;
    const before = loop[(index + loop.length - 1) % loop.length]!;
    const point = here(x, z);
    front.left.push(point);
    front.right.push(point);
    finish(front);
    before.front.right.push(point);
    next.front.left.push(point);
    next.x = x;
    next.z = z;
    loop.splice(index, 1);
  };

  /** Re-aims every corner; where two walls meet back to back, closes the ridge. */
  const settle = (loop: Loop): boolean => {
    for (let guard = 0; guard < 400; guard++) {
      if (loop.length <= 2) {
        retire(loop);
        return false;
      }
      let ridge = -1;
      for (let index = 0; index < loop.length; index++) if (!aim(loop, index)) ridge = index;
      if (ridge < 0) return true;
      const previousIndex = (ridge + loop.length - 1) % loop.length;
      const corner = loop[ridge]!;
      const start = loop[previousIndex]!;
      const end = loop[(ridge + 1) % loop.length]!;
      const back = Math.hypot(start.x - corner.x, start.z - corner.z);
      const forward = Math.hypot(end.x - corner.x, end.z - corner.z);
      if (back <= forward) collapse(loop, previousIndex, start.x, start.z);
      else collapse(loop, ridge, end.x, end.z);
    }
    return false;
  };

  for (const [index, ring] of [outer, ...holes].entries()) {
    const points = tidy(ring, index === 0);
    if (points.length < 3 || Math.abs(doubleArea(points)) < 0.02) {
      if (index === 0) return undefined;
      continue;
    }
    budget += points.length * 6;
    const loop: Loop = points.map((a, at) => {
      const b = points[(at + 1) % points.length]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / length;
      const dz = (b.z - a.z) / length;
      const front: Front = {
        side: { dx, dz, nx: -dz, nz: dx },
        left: [here(a.x, a.z)],
        right: [here(b.x, b.z)],
      };
      return {
        front,
        x: a.x,
        z: a.z,
        vx: 0,
        vz: 0,
        reflex: false,
        hit: Infinity,
        seenVx: NaN,
        seenVz: NaN,
        fresh: true,
      };
    });
    if (settle(loop)) loops.push(loop);
    else if (index === 0) return undefined;
  }

  /**
   * Predicts when a reflex corner meets one moving wall. Corners keep their
   * velocity between events, so a prediction holds until either side changes.
   */
  const predict = (corner: Corner, previous: Corner, start: Corner, end: Corner) => {
    if (start === corner || start === previous) return;
    const { side } = start.front;
    const rate = corner.vx * side.nx + corner.vz * side.nz - 1;
    if (rate > -1e-9) return;
    const gap = (corner.x - start.x) * side.nx + (corner.z - start.z) * side.nz;
    if (gap < -1e-4) return;
    const time = Math.max(0, -gap / rate);
    if (inset + time >= corner.hit - EPS) return;
    const x = corner.x + corner.vx * time;
    const z = corner.z + corner.vz * time;
    const from =
      (x - start.x - start.vx * time) * side.dx + (z - start.z - start.vz * time) * side.dz;
    if (from < -1e-5) return;
    const to = (end.x + end.vx * time - x) * side.dx + (end.z + end.vz * time - z) * side.dz;
    if (to < -1e-5) return;
    corner.hit = inset + time;
    corner.struck = start;
  };

  while (loops.length) {
    if (budget-- < 0) return undefined;
    let wait = limit - inset;
    let edge: { loop: Loop; index: number } | undefined;
    let split: { loop: Loop; index: number; other: Loop; at: number } | undefined;
    const changed: Corner[] = [];
    const ends: Corner[] = [];
    // Only inward corners can run into another wall, and most plans have none.
    const splits = loops.some((loop) => loop.some(({ reflex }) => reflex));
    for (const loop of loops) {
      for (let index = 0; index < loop.length; index++) {
        const corner = loop[index]!;
        const next = loop[index + 1 === loop.length ? 0 : index + 1]!;
        const { dx, dz } = corner.front.side;
        const length = (next.x - corner.x) * dx + (next.z - corner.z) * dz;
        const rate = (next.vx - corner.vx) * dx + (next.vz - corner.vz) * dz;
        // Shorter than nothing means rounding has already carried it past zero.
        const time =
          length <= EPS && rate <= 0 ? 0 : rate < -1e-9 ? Math.max(0, -length / rate) : Infinity;
        if (time < wait - EPS || (time <= wait && !edge && time < limit - inset)) {
          wait = time;
          edge = { loop, index };
        }
        if (!splits) continue;
        corner.fresh = corner.vx !== corner.seenVx || corner.vz !== corner.seenVz;
        // A wall also changes when the corner at its far end does.
        if (
          corner.fresh ||
          corner.seenNext !== next ||
          next.vx !== next.seenVx ||
          next.vz !== next.seenVz
        ) {
          changed.push(corner);
          ends.push(next);
        }
      }
    }
    let first: Corner | undefined;
    if (splits) {
      for (const loop of loops)
        for (let index = 0; index < loop.length; index++) {
          const corner = loop[index]!;
          corner.seenVx = corner.vx;
          corner.seenVz = corner.vz;
          corner.seenNext = loop[index + 1 === loop.length ? 0 : index + 1]!;
        }
      const moved = new Set(changed);
      const alive = new Set<Corner>();
      for (const loop of loops) for (const corner of loop) alive.add(corner);
      for (const loop of loops) {
        for (let index = 0; index < loop.length; index++) {
          const corner = loop[index]!;
          if (!corner.reflex) continue;
          const previous = loop[index === 0 ? loop.length - 1 : index - 1]!;
          const { struck } = corner;
          if (
            corner.fresh ||
            (struck && (moved.has(struck) || !alive.has(struck) || struck === previous))
          ) {
            corner.hit = Infinity;
            corner.struck = undefined;
            for (const other of loops)
              for (let at = 0; at < other.length; at++)
                predict(corner, previous, other[at]!, other[at + 1 === other.length ? 0 : at + 1]!);
          } else {
            for (let at = 0; at < changed.length; at++)
              predict(corner, previous, changed[at]!, ends[at]!);
          }
          const time = Math.max(0, corner.hit - inset);
          if (corner.struck && time < wait - EPS) {
            wait = time;
            first = corner;
          }
        }
      }
    }
    if (first?.struck) {
      const struck = first.struck;
      const loop = loops.find((item) => item.includes(first))!;
      const other = loops.find((item) => item.includes(struck))!;
      split = { loop, index: loop.indexOf(first), other, at: other.indexOf(struck) };
      edge = undefined;
    }
    if (!Number.isFinite(wait)) return undefined;
    inset += wait;
    for (const loop of loops)
      for (const corner of loop) {
        corner.x += corner.vx * wait;
        corner.z += corner.vz * wait;
      }

    if (edge) {
      const { loop, index } = edge;
      const corner = loop[index]!;
      const next = loop[(index + 1) % loop.length]!;
      collapse(loop, index, (corner.x + next.x) / 2, (corner.z + next.z) / 2);
      if (!settle(loop)) loops = loops.filter((item) => item !== loop);
    } else if (split) {
      const { loop, index, other, at } = split;
      const corner = loop[index]!;
      const struck = other[at]!;
      const end = other[(at + 1) % other.length]!;
      const { x, z } = corner;
      const point = here(x, z);
      struck.front.left.push(here(struck.x, struck.z));
      struck.front.right.push(here(end.x, end.z));
      finish(struck.front);
      const near: Corner = {
        ...struck,
        front: { side: struck.front.side, left: [here(struck.x, struck.z)], right: [point] },
        hit: Infinity,
        struck: undefined,
        seenVx: NaN,
      };
      const far: Corner = {
        ...struck,
        x,
        z,
        front: { side: struck.front.side, left: [point], right: [here(end.x, end.z)] },
        hit: Infinity,
        struck: undefined,
        seenVx: NaN,
      };
      const previous = loop[(index + loop.length - 1) % loop.length]!;
      previous.front.right.push(point);
      corner.front.left.push(point);
      const from = (ring: Loop, start: number, count: number) =>
        Array.from({ length: count }, (_, step) => ring[(start + step) % ring.length]!);
      const made: Loop[] =
        loop === other
          ? [
              // From the corner round to the struck wall, and from there back.
              [...from(loop, index, (at - index + loop.length) % loop.length), near],
              [far, ...from(loop, at + 1, (index - at - 1 + loop.length) % loop.length)],
            ]
          : [
              [
                far,
                ...from(other, at + 1, other.length - 1),
                near,
                ...from(loop, index, loop.length),
              ],
            ];
      loops = loops.filter((item) => item !== loop && item !== other);
      for (const item of made) if (settle(item)) loops.push(item);
    } else {
      // Cut off level at the limit.
      const rings = loops.map((loop) => loop.map(({ x, z }) => here(x, z)));
      for (const loop of loops) retire(loop);
      const solid = rings.filter((ring) => doubleArea(ring) > EPS);
      const open = rings.filter((ring) => doubleArea(ring) < -EPS);
      for (const ring of solid) {
        const inside = open.filter((hole) => contains(ring, hole[0]!));
        top.push(...triangulate(ring, inside));
      }
      loops = [];
    }
  }

  // Trust the result only if it covers the footprint exactly once.
  const wanted =
    Math.abs(doubleArea(outer)) - holes.reduce((sum, hole) => sum + Math.abs(doubleArea(hole)), 0);
  let covered = 0;
  for (const slope of slopes) {
    const area = doubleArea(slope);
    if (area < -0.05) return undefined;
    covered += area;
  }
  for (const triangle of top) covered += Math.abs(doubleArea(triangle));
  if (!(Math.abs(covered - wanted) <= Math.max(0.2, wanted * 0.01))) return undefined;
  return { slopes, top, depth: inset };
}

function contains(ring: readonly Vec2[], { x, z }: Vec2): boolean {
  let inside = false;
  ring.forEach((a, index) => {
    const b = ring[(index + ring.length - 1) % ring.length]!;
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z)) inside = !inside;
  });
  return inside;
}

export function triangulate<T extends Vec2>(
  ring: readonly T[],
  holes: readonly (readonly T[])[] = [],
): [T, T, T][] {
  const flat = [ring, ...holes].flat();
  const vectors = (points: readonly T[]) => points.map(({ x, z }) => new Vector2(x, z));
  return ShapeUtils.triangulateShape(vectors(ring), holes.map(vectors)).map(
    (face) => face.map((index) => flat[index]!) as [T, T, T],
  );
}
