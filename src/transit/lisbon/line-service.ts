import type { Vec2 } from "../../contracts";

/**
 * Service logic for a shuttle line with several vehicles on one alignment
 * (the 28E tram, the ferries). Pure and deterministic: callers pass the
 * obstacles each step and read positions back.
 *
 * Each car runs to the next station in its direction, dwells, and reverses at
 * the termini. Cars brake for anything standing on their track ahead (the
 * player, a parked car, traffic, the next car in the same direction) and ring
 * the bell while held up. Cars that start in opposite directions run on the
 * two sides of the centreline (`laneOffset`) and do not block each other.
 */
export interface LinePath {
  readonly length: number;
  /** Point and unit tangent at a distance along the centreline. */
  at(distance: number): { x: number; z: number; tx: number; tz: number };
}

export interface LineStation {
  readonly id: string;
  readonly name: string;
  readonly distance: number;
  /** Longer dwell; on a shuttle the car reverses here. */
  readonly terminal?: boolean;
}

export interface LineCarInit {
  readonly id: string;
  readonly distance: number;
  readonly direction: 1 | -1;
}

/**
 * Something standing in the street. Without a footprint it is a person or a
 * point; with one, the whole body has to be clear of the car's swept path.
 */
export interface TrackObstacle extends Vec2 {
  readonly heading?: number;
  readonly halfLength?: number;
  readonly halfWidth?: number;
}

/** Two distances on a forward loop can traverse the very same rails. */
export interface TrackBlock {
  readonly start: number;
  readonly end: number;
  readonly otherStart: number;
  readonly otherEnd: number;
}

export interface LineServiceOptions {
  /** Occupancy limits for a forward loop, away from its seam. */
  readonly blocks?: readonly TrackBlock[];
  readonly path: LinePath;
  readonly stations: readonly LineStation[];
  readonly cars: readonly LineCarInit[];
  readonly cruiseMps: number;
  readonly accelMps2?: number;
  readonly decelMps2?: number;
  readonly dwellSeconds?: number;
  readonly terminalDwellSeconds?: number;
  /**
   * Lateral offset of a car's own lane, metres to the right of its first
   * direction of travel. It keeps that lane when it turns back, so a funicular
   * stays on its rails instead of hopping across to the other track.
   */
  readonly laneOffset?: number;
  /** Half the vehicle length plus a margin: how far before an obstacle it stops. */
  readonly stopGap?: number;
  /** The vehicle's own body, for keeping clear of cars and buses. */
  readonly halfLength?: number;
  readonly halfWidth?: number;
  /** Half width of the swept track used for obstacle checks. */
  readonly trackHalfWidth?: number;
  /** Closed loop: cars run forward forever and wrap at the end. */
  readonly loop?: boolean;
}

export interface LineCar {
  readonly id: string;
  distance: number;
  direction: 1 | -1;
  speed: number;
  dwell: number;
  doorOpen: boolean;
  /** Station the car is standing at, if any. */
  station: LineStation | undefined;
  /** Last station served, so a departing car does not stop there again. */
  lastStation: LineStation | undefined;
  blocked: boolean;
  /** What the car last braked for (an obstacle position), for diagnostics. */
  blocker: Vec2 | undefined;
  /** Seconds held up by soft obstacles; past a limit the car creeps through. */
  heldBySoft: number;
  /** Distance left to creep while ignoring soft obstacles. */
  creep: number;
  /** Increments each time the bell rings. */
  bells: number;
  manual: number | undefined;
  bellTimer: number;
  /** The car's fixed lane: signed metres to the right of the path direction. */
  readonly lane: number;
  x: number;
  z: number;
  heading: number;
}

/** Room a car leaves between its side and a body beside the rails. */
const SIDE_ROOM_M = 0.15;
/** Room it leaves between its nose and a body on them. */
const NOSE_ROOM_M = 1.2;

export function createLineService(options: LineServiceOptions) {
  const {
    path,
    cruiseMps,
    accelMps2 = 1.1,
    decelMps2 = 1.6,
    dwellSeconds = 9,
    terminalDwellSeconds = 18,
    laneOffset = 0,
    stopGap = 7,
    trackHalfWidth = 2.1,
    halfLength = stopGap,
    halfWidth = trackHalfWidth,
    loop = false,
  } = options;
  const length = path.length;
  /** Forward distance from `a` to `b` along the line (wrapping on loops). */
  const forward = (a: number, b: number) => (loop ? (((b - a) % length) + length) % length : b - a);
  const wrap = (s: number) => (loop ? ((s % length) + length) % length : s);
  const stations = [...options.stations].sort((a, b) => a.distance - b.distance);
  const first = stations[0];
  const last = stations.at(-1);
  const cars: LineCar[] = options.cars.map((init) => ({
    id: init.id,
    distance: Math.min(length, Math.max(0, init.distance)),
    direction: loop ? 1 : init.direction,
    speed: 0,
    dwell: 0,
    doorOpen: false,
    station: undefined,
    lastStation: undefined,
    blocked: false,
    blocker: undefined,
    heldBySoft: 0,
    creep: 0,
    bells: 0,
    manual: undefined,
    bellTimer: 0,
    lane: laneOffset * (loop ? 1 : init.direction),
    x: 0,
    z: 0,
    heading: 0,
  }));

  function place(car: LineCar) {
    const p = path.at(car.distance);
    const tx = p.tx * car.direction;
    const tz = p.tz * car.direction;
    // Right of the path in game axes (X east, Z south) is (−tz, tx).
    car.x = p.x - p.tz * car.lane;
    car.z = p.z + p.tx * car.lane;
    car.heading = Math.atan2(-tx, -tz);
  }
  for (const car of cars) place(car);

  // Build two directed approaches to each crossing. This is separate from
  // road traffic clearance, so a held car can never creep past a red signal.
  const signals = (loop ? options.blocks : undefined)
    ?.flatMap(({ start, end, otherStart, otherEnd }) => [
      { entry: start, from: otherStart, to: otherEnd },
      { entry: otherStart, from: start, to: end },
    ])
    .sort((a, b) => a.entry - b.entry);

  function trackClearance(car: LineCar, lookahead: number) {
    if (!signals) return Infinity;
    for (const signal of signals) {
      const ahead = signal.entry - car.distance;
      if (ahead < 0) continue;
      if (ahead > lookahead) break;
      for (const other of cars) {
        if (other === car) continue;
        if (other.distance >= signal.from && other.distance <= signal.to) return ahead;
        // The closer nose gets priority on approach. Break ties by vehicle
        // identity so that two trams braking together cannot both wait.
        const rival = signal.from - other.distance;
        if (rival > 0 && (rival < ahead || (rival === ahead && other.id < car.id))) return ahead;
      }
    }
    return Infinity;
  }

  function nextStation(car: LineCar) {
    if (car.direction > 0) {
      const ahead = stations.find((s) => s.distance > car.distance - 0.5 && s !== car.lastStation);
      if (ahead || !loop) return ahead;
      return stations.find((s) => s !== car.lastStation);
    }
    for (let i = stations.length - 1; i >= 0; i--) {
      const s = stations[i]!;
      if (s.distance < car.distance + 0.5 && s !== car.lastStation) return s;
    }
    return undefined;
  }
  const isTerminal = (station: LineStation) =>
    station.terminal ?? (!loop && (station === first || station === last));

  // A car that starts at a station has its doors open there from the first frame.
  for (const car of cars) {
    const station = stations.find((stop) => Math.abs(stop.distance - car.distance) < 0.5);
    if (station) arrive(car, station);
  }
  function arrive(car: LineCar, station: LineStation) {
    car.distance = station.distance;
    car.speed = 0;
    car.station = station;
    car.doorOpen = true;
    car.dwell = isTerminal(station) ? terminalDwellSeconds : dwellSeconds;
  }

  const nearby: TrackObstacle[] = [];
  /** Free distance ahead of `car` before something on its track. */
  function clearance(car: LineCar, obstacles: readonly TrackObstacle[], lookahead: number) {
    let free = Infinity;
    // Other cars running the same way.
    for (const other of cars) {
      if (other === car || other.direction !== car.direction) continue;
      const ahead = loop
        ? forward(car.distance, other.distance)
        : (other.distance - car.distance) * car.direction;
      if (ahead > 0 && ahead < lookahead) free = Math.min(free, ahead - stopGap * 2);
    }
    // Only what the car could reach within the lookahead needs the track samples.
    const reach = lookahead + 8;
    nearby.length = 0;
    for (const o of obstacles) {
      const dx = o.x - car.x;
      const dz = o.z - car.z;
      const far = reach + (o.halfLength ?? 0) + (o.halfWidth ?? 0);
      if (dx * dx + dz * dz <= far * far) nearby.push(o);
    }
    if (!nearby.length) return free;
    // Sample the track ahead every 2 m and test obstacles against the lane.
    const step = 2;
    for (let d = 0; d <= lookahead; d += step) {
      const s = wrap(car.distance + d * car.direction);
      if (s < 0 || s > length) break;
      const p = path.at(s);
      const tx = p.tx * car.direction;
      const tz = p.tz * car.direction;
      const lx = p.x - p.tz * car.lane;
      const lz = p.z + p.tx * car.lane;
      for (const o of nearby) {
        const dx = o.x - lx;
        const dz = o.z - lz;
        const { heading, halfLength: long = 0, halfWidth: wide = 0 } = o;
        const size = 6 + long + wide;
        if (Math.abs(dx) > size || Math.abs(dz) > size) continue;
        const along = dx * tx + dz * tz;
        const across = -dx * tz + dz * tx;
        if (heading !== undefined) {
          const cos = Math.abs(Math.sin(heading) * tx + Math.cos(heading) * tz);
          const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
          const depth = long * cos + wide * sin;
          const face = d + along - depth;
          if (
            Math.abs(across) >= halfWidth + SIDE_ROOM_M + long * sin + wide * cos ||
            Math.abs(along) >= depth + step / 2 + 0.01 ||
            d + along + depth < halfLength
          )
            continue;
          if (face - halfLength - NOSE_ROOM_M < free) car.blocker = o;
          free = Math.min(free, face - halfLength - NOSE_ROOM_M);
          return free;
        }
        if (Math.abs(across) < trackHalfWidth && Math.abs(along) < step / 2 + 0.01) {
          if (d + along - stopGap < free) car.blocker = o;
          free = Math.min(free, d + along - stopGap);
          return free;
        }
      }
    }
    return free;
  }

  /**
   * `obstacles` always stop a car (the player, the player's car). `soft`
   * obstacles (AI traffic that cannot yet yield to trams) stop it for three
   * seconds; then it creeps through at walking pace for 15 m, nudging them.
   */
  function step(
    seconds: number,
    obstacles: readonly TrackObstacle[] = [],
    soft: readonly TrackObstacle[] = [],
  ) {
    const dt = Math.min(0.1, Math.max(0, seconds));
    if (!dt) return;
    for (const car of cars) {
      if (car.manual !== undefined) {
        driveManually(car, dt, obstacles, soft);
        continue;
      }
      if (car.dwell > 0) {
        car.dwell -= dt;
        car.speed = 0;
        if (car.dwell > 0) continue;
      }
      // Also after a zero dwell, or when the cab was handed back at a platform.
      if (car.doorOpen || car.station) {
        car.doorOpen = false;
        if (car.station) {
          const end =
            (car.direction > 0 && car.station === last) ||
            (car.direction < 0 && car.station === first);
          if (end && !loop) car.direction = car.direction > 0 ? -1 : 1;
          car.lastStation = car.station;
          car.station = undefined;
        }
      }
      const target = nextStation(car);
      const toStop = target
        ? loop
          ? forward(car.distance, target.distance)
          : Math.abs(target.distance - car.distance)
        : Infinity;
      const brakingDistance = (car.speed * car.speed) / (2 * decelMps2);
      const lookahead = brakingDistance + stopGap + 12;
      const hard = Math.min(clearance(car, obstacles, lookahead), trackClearance(car, lookahead));
      const yielding = car.creep <= 0 && soft.length ? clearance(car, soft, lookahead) : Infinity;
      const free = Math.min(hard, yielding);
      if (yielding < hard && yielding < 1 && car.speed < 0.2) car.heldBySoft += dt;
      else car.heldBySoft = 0;
      if (car.heldBySoft > 3) {
        car.heldBySoft = 0;
        car.creep = 15;
      }
      const limit = Math.min(toStop, Math.max(0, free));
      const allowed = Math.min(
        car.creep > 0 ? 1.4 : cruiseMps,
        Math.sqrt(2 * decelMps2 * Math.max(0, limit - 0.2)),
      );
      car.blocked = free < toStop && allowed < cruiseMps - 0.5 && free < brakingDistance + 4;
      if (car.speed < allowed) car.speed = Math.min(allowed, car.speed + accelMps2 * dt);
      else car.speed = Math.max(allowed, car.speed - decelMps2 * 1.6 * dt);
      const move = Math.min(car.speed * dt, Math.max(0, limit));
      if (car.creep > 0) car.creep -= move;
      car.distance = loop
        ? wrap(car.distance + move)
        : Math.min(length, Math.max(0, car.distance + move * car.direction));
      if (target && (!signals || toStop <= free) && toStop - move < 0.35 && car.speed < 0.6) {
        arrive(car, target);
      }
      if (car.blocked && car.speed < 0.5) {
        car.bellTimer -= dt;
        if (car.bellTimer <= 0) {
          car.bells++;
          car.bellTimer = 3;
        }
      } else car.bellTimer = 0;
      place(car);
    }
  }

  function driveManually(
    car: LineCar,
    dt: number,
    obstacles: readonly TrackObstacle[],
    soft: readonly TrackObstacle[],
  ) {
    car.dwell = 0;
    const throttle = Math.max(-1, Math.min(1, car.manual ?? 0));
    const top = cruiseMps * 1.3;
    if (throttle > 0) {
      const target = top * throttle;
      car.speed =
        car.speed < target
          ? Math.min(target, car.speed + accelMps2 * 1.2 * dt)
          : Math.max(target, car.speed - 0.4 * dt);
    }
    if (throttle < 0) car.speed = Math.max(0, car.speed + throttle * decelMps2 * 1.8 * dt);
    if (throttle === 0) car.speed = Math.max(0, car.speed - 0.25 * dt); // coasting
    const brakingDistance = (car.speed * car.speed) / (2 * decelMps2 * 1.6);
    const lookahead = brakingDistance + stopGap + 12;
    const hard = Math.min(clearance(car, obstacles, lookahead), trackClearance(car, lookahead));
    // As on the timetable: traffic holds the cab for three seconds, then it nudges through.
    const yielding = car.creep <= 0 && soft.length ? clearance(car, soft, lookahead) : Infinity;
    if (throttle > 0 && yielding < hard && yielding < 1 && car.speed < 0.2) car.heldBySoft += dt;
    else car.heldBySoft = 0;
    if (car.heldBySoft > 3) {
      car.heldBySoft = 0;
      car.creep = 15;
    }
    const free = Math.min(hard, yielding);
    const interlock = Math.sqrt(2 * decelMps2 * 1.6 * Math.max(0, free - 0.2));
    car.blocked = interlock < car.speed + 0.01 && free < brakingDistance + 4;
    car.speed = Math.min(car.speed, interlock, car.creep > 0 ? 1.4 : Infinity);
    const move = Math.min(car.speed * dt, Math.max(0, free));
    if (car.creep > 0) car.creep -= move;
    car.distance = loop
      ? wrap(car.distance + move)
      : Math.min(length, Math.max(0, car.distance + move * car.direction));
    if (!loop && (car.distance <= 0 || car.distance >= length)) car.speed = 0;
    // Doors open whenever the driver stops at a platform.
    const at = stations.find(
      (s) =>
        Math.abs(forward(s.distance, car.distance)) < 4 ||
        Math.abs(forward(car.distance, s.distance)) < 4,
    );
    car.station = car.speed < 0.3 ? at : undefined;
    car.doorOpen = car.station !== undefined;
    if (car.station) car.lastStation = car.station;
    place(car);
  }

  return {
    cars: cars as readonly LineCar[],
    stations,
    step,
    /** Ends the current dwell early (the player boarded and wants to go). */
    depart(car: LineCar) {
      if (car.dwell > 0) car.dwell = Math.min(car.dwell, 1.5);
    },
  };
}
export type LineService = ReturnType<typeof createLineService>;

/** A polyline as a `LinePath`, with binary-searched distance lookups. */
export function polylinePath(points: readonly Vec2[]): LinePath & { points: readonly Vec2[] } {
  const cumulative = [0];
  /** Unit direction of each segment; a repeated vertex borrows its neighbour's. */
  const directions: { tx: number; tz: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    cumulative.push(cumulative[i - 1]! + span);
    directions.push(
      span > 1e-9
        ? { tx: (b.x - a.x) / span, tz: (b.z - a.z) / span }
        : (directions.at(-1) ?? { tx: 0, tz: 0 }),
    );
  }
  for (let i = directions.length - 2; i >= 0; i--)
    if (!directions[i]!.tx && !directions[i]!.tz) directions[i] = directions[i + 1]!;
  const length = cumulative.at(-1) ?? 0;
  return {
    points,
    length,
    at(distance: number) {
      if (!points.length) return { x: 0, z: 0, tx: 0, tz: 0 };
      const s = Number.isNaN(distance) ? 0 : Math.min(length, Math.max(0, distance));
      let lo = 0;
      let hi = cumulative.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cumulative[mid]! <= s) lo = mid;
        else hi = mid;
      }
      const a = points[lo]!;
      const b = points[hi] ?? a;
      const span = cumulative[hi]! - cumulative[lo]! || 1;
      const t = (s - cumulative[lo]!) / span;
      const { tx, tz } = directions[lo] ?? { tx: 0, tz: 0 };
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx, tz };
    },
  };
}
