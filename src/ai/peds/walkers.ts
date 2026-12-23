import { advancePhase } from "../../animation/gait";
import type { PedestrianState, Vec3 } from "../../contracts";

/** What the renderer remembers about a pedestrian between frames. */
export interface Walker {
  /** Stable per-person hash, so callers need not re-hash the id every frame. */
  readonly seed: number;
  readonly position: { x: number; y: number; z: number };
  heading: number;
  /** Eased ground speed, so people start and stop over a step. */
  speed: number;
  /** Stride phase, 0 to 1. It advances with distance covered, not with time. */
  phase: number;
  /** Rise per metre in the walking direction. */
  slope: number;
  /** Seconds since this walker was first drawn, offset so no two match. */
  age: number;
  seen: number;
  /** Frame of the last ground sample, so hills are read a few frames apart. */
  groundFrame: number;
  /** Sidestep that keeps this walker clear of others, in metres. */
  readonly aside: { x: number; z: number };
}

/** A car people have to walk around. */
export interface StreetCar {
  readonly position: Vec3;
  readonly heading: number;
  readonly halfExtents: { readonly x: number; readonly z: number };
}

export interface WalkerOptions {
  /** Traffic near the crowd, so nobody is drawn inside a car. */
  readonly cars?: () => readonly StreetCar[];
  /** Ground height, so feet follow the hill between path nodes. */
  readonly groundAt?: (x: number, z: number) => number | undefined;
  /** Largest distance people keep to the right of their path. */
  readonly keepRight?: number;
}

/** People keep this far apart, centre to centre. */
const ROOM = 0.75;
const TURN_RATE = 9;
/** Shoulder room between a walker and the side of a car. */
const CAR_ROOM = 0.35;
const ACCELERATION = 5;

export function turnTowards(from: number, to: number, share: number): number {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + gap * share;
}

/** Slides a point that falls within a car out through the nearest side. */
export function stepAroundCar(point: { x: number; y: number; z: number }, car: StreetCar): void {
  const dx = point.x - car.position.x;
  const dz = point.z - car.position.z;
  if (Math.abs(point.y - car.position.y) > 2) return;
  const reachX = car.halfExtents.x + CAR_ROOM;
  const reachZ = car.halfExtents.z + CAR_ROOM;
  if (dx * dx + dz * dz > reachX * reachX + reachZ * reachZ) return;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const side = dx * cos - dz * sin;
  const along = dx * sin + dz * cos;
  const outSide = car.halfExtents.x + CAR_ROOM - Math.abs(side);
  const outAlong = car.halfExtents.z + CAR_ROOM - Math.abs(along);
  if (outSide <= 0 || outAlong <= 0) return;
  if (outSide <= outAlong) {
    const push = side < 0 ? -outSide : outSide;
    point.x += cos * push;
    point.z -= sin * push;
  } else {
    const push = along < 0 ? -outAlong : outAlong;
    point.x += sin * push;
    point.z += cos * push;
  }
}

/** Turns simulation states into smooth, grounded walkers. */
export function createWalkers(options: WalkerOptions = {}) {
  const walkers = new Map<string, Walker>();
  const keepRight = options.keepRight ?? 0;
  let frame = 0;
  let frameCars: readonly StreetCar[] = [];
  /** Walkers already placed this frame, bucketed by cell so room checks stay local. */
  const grid = new Map<string, Walker[]>();
  const cellKey = (x: number, z: number) => `${Math.floor(x / ROOM)},${Math.floor(z / ROOM)}`;

  /** Eases a walker away from anyone within arm's reach, and back once they pass. */
  function makeRoom(walker: Walker, x: number, z: number, seconds: number) {
    let pushX = 0;
    let pushZ = 0;
    const px = x + walker.aside.x;
    const pz = z + walker.aside.z;
    const cellX = Math.floor(px / ROOM);
    const cellZ = Math.floor(pz / ROOM);
    for (let dxCell = -1; dxCell <= 1; dxCell += 1) {
      for (let dzCell = -1; dzCell <= 1; dzCell += 1) {
        const bucket = grid.get(`${cellX + dxCell},${cellZ + dzCell}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other === walker) continue;
          let dx = px - other.position.x;
          let dz = pz - other.position.z;
          const distanceSq = dx * dx + dz * dz;
          if (distanceSq >= ROOM * ROOM) continue;
          let distance = Math.sqrt(distanceSq);
          if (distance < 0.01) {
            // Exactly on top of each other: part to either side of the path.
            const side = walker.age > other.age ? 1 : -1;
            dx = Math.cos(walker.heading) * side;
            dz = -Math.sin(walker.heading) * side;
            distance = 1;
          }
          const push = (ROOM - Math.min(distance, ROOM * 0.99)) / distance;
          pushX += dx * push;
          pushZ += dz * push;
        }
      }
    }
    const { aside } = walker;
    const ease = Math.min(1, seconds * 5);
    aside.x += pushX * ease - aside.x * Math.min(1, seconds * 0.8);
    aside.z += pushZ * ease - aside.z * Math.min(1, seconds * 0.8);
    const reach = Math.hypot(aside.x, aside.z);
    if (reach > ROOM) {
      aside.x *= ROOM / reach;
      aside.z *= ROOM / reach;
    }
  }

  return {
    /** Call once per frame before `follow`, and `sweep` afterwards. */
    begin() {
      frame += 1;
      frameCars = options.cars?.() ?? [];
      grid.clear();
    },
    follow(state: PedestrianState, seed: number, scale: number, seconds: number): Walker {
      const target = Math.hypot(state.velocity.x, state.velocity.z);
      let walker = walkers.get(state.id);
      if (!walker) {
        walker = {
          seed,
          position: { ...state.position },
          heading: state.heading,
          speed: target,
          phase: (seed % 97) / 97,
          slope: 0,
          age: seed % 61,
          seen: frame,
          groundFrame: -1000,
          aside: { x: 0, z: 0 },
        };
        walkers.set(state.id, walker);
      }
      walker.seen = frame;
      walker.age += seconds;
      walker.heading = turnTowards(
        walker.heading,
        state.heading,
        1 - Math.exp(-TURN_RATE * seconds),
      );
      // The path position is exact; the speed shown is what was really covered.
      const step = ACCELERATION * seconds;
      walker.speed += Math.max(-step, Math.min(step, target - walker.speed));
      walker.phase = advancePhase(walker.phase, walker.speed / scale, seconds);

      const aside = keepRight * (0.35 + 0.65 * ((seed % 17) / 16));
      const { position } = walker;
      const sin = Math.sin(walker.heading);
      const cos = Math.cos(walker.heading);
      const x = state.position.x + cos * aside;
      const z = state.position.z - sin * aside;
      if (keepRight) makeRoom(walker, x, z, seconds);
      position.x = x + walker.aside.x;
      position.z = z + walker.aside.z;
      position.y = state.position.y;
      const key = cellKey(position.x, position.z);
      const bucket = grid.get(key);
      if (bucket) bucket.push(walker);
      else grid.set(key, [walker]);
      for (const car of frameCars) stepAroundCar(position, car);
      if (options.groundAt) {
        // Ground is smooth and people walk slowly: read it every fourth frame,
        // staggered by seed so the work is spread across frames.
        if (walker.groundFrame < 0) walker.groundFrame = frame - 4 + (seed % 4);
        if (frame - walker.groundFrame >= 4) {
          walker.groundFrame = frame;
          const reach = 0.4;
          const here = options.groundAt(position.x, position.z);
          const ahead = options.groundAt(position.x - sin * reach, position.z - cos * reach);
          const behind = options.groundAt(position.x + sin * reach, position.z + cos * reach);
          if (here !== undefined) position.y = here;
          if (ahead !== undefined && behind !== undefined)
            walker.slope = Math.max(-0.45, Math.min(0.45, (ahead - behind) / (2 * reach)));
        }
      } else walker.slope = 0;
      return walker;
    },
    /** Forgets everyone who was not drawn this frame. */
    sweep() {
      for (const [id, walker] of walkers) if (walker.seen !== frame) walkers.delete(id);
    },
    get size() {
      return walkers.size;
    },
  };
}
