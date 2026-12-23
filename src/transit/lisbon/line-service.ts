import type { Vec2 } from "../../contracts";

/**
 * Service logic for a shuttle line with several vehicles on one alignment
 * (the 28E tram, the ferries). Pure and deterministic: callers pass the
 * obstacles each step and read positions back.
 *
 * Each car runs to the next station in its direction, dwells, and reverses at
 * the termini. Cars brake for anything standing on their track ahead (the
 * player, a parked car, traffic, the next car in the same direction) and ring
 * the bell while held up. Cars in opposite directions run on the two sides of
 * the centreline (`laneOffset`) and do not block each other.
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

export interface LineServiceOptions {
  readonly path: LinePath;
  readonly stations: readonly LineStation[];
  readonly cars: readonly LineCarInit[];
  readonly cruiseMps: number;
  readonly accelMps2?: number;
  readonly decelMps2?: number;
  readonly dwellSeconds?: number;
  readonly terminalDwellSeconds?: number;
  /**
   * Lateral offset of each car's own lane, metres right of the mapped
   * centreline. A car keeps its lane in both directions, so a shuttle car
   * stays on its rail and does not hop sideways when it turns back.
   */
  readonly laneOffset?: number;
  /** Half the vehicle length plus a margin: how far before an obstacle it stops. */
  readonly stopGap?: number;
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
  /**
   * Set while the player drives this car from the cab: throttle −1..1. The
   * timetable is suspended, but the safety interlock still stops the car for
   * anything on the track.
   */
  manual: number | undefined;
  bellTimer: number;
  /** Lane side the car runs on: metres right of the path direction, signed. */
  lane: number;
  x: number;
  z: number;
  heading: number;
}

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
    // Right of travel in game axes (X east, Z south) is (−tz, tx). A car's
    // lane is fixed to the right of the path, so it holds its own track in
    // both directions and does not hop sideways when it turns back.
    car.x = p.x - p.tz * car.lane;
    car.z = p.z + p.tx * car.lane;
    car.heading = Math.atan2(-tx, -tz);
  }
  for (const car of cars) place(car);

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
  const nearby: Vec2[] = [];

  // A car that starts on a station opens its doors there straight away, so
  // the timetable and boarding agree from the first frame.
  for (const car of cars) {
    const station = stations.find((stop) => Math.abs(stop.distance - car.distance) < 0.5);
    if (!station) continue;
    car.station = station;
    car.doorOpen = true;
    car.dwell = isTerminal(station) ? terminalDwellSeconds : dwellSeconds;
  }

  /** Free distance ahead of `car` before something on its track. */
  function clearance(car: LineCar, obstacles: readonly Vec2[], lookahead: number) {
    let free = Infinity;
    // Other cars running the same way.
    for (const other of cars) {
      if (other === car || other.direction !== car.direction) continue;
      const ahead = loop
        ? forward(car.distance, other.distance)
        : (other.distance - car.distance) * car.direction;
      if (ahead > 0 && ahead < lookahead) free = Math.min(free, ahead - stopGap * 2);
    }
    if (!obstacles.length) return free;
    // Nothing within reach of the car can be on the track ahead: skip sampling.
    const reach = lookahead + 8;
    const reachSq = reach * reach;
    nearby.length = 0;
    for (const o of obstacles) {
      const dx = o.x - car.x;
      const dz = o.z - car.z;
      if (dx * dx + dz * dz > reachSq) continue;
      nearby.push(o);
    }
    if (nearby.length === 0) return free;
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
        if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
        const along = dx * tx + dz * tz;
        const across = -dx * tz + dz * tx;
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
  function step(seconds: number, obstacles: readonly Vec2[] = [], soft: readonly Vec2[] = []) {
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
      const hard = clearance(car, obstacles, lookahead);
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
      if (target && toStop - move < 0.35 && car.speed < 0.6) {
        car.distance = target.distance;
        car.speed = 0;
        car.station = target;
        car.doorOpen = true;
        car.dwell = isTerminal(target) ? terminalDwellSeconds : dwellSeconds;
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
    obstacles: readonly Vec2[],
    soft: readonly Vec2[],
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
    const hard = clearance(car, obstacles, lookahead);
    // AI traffic holds the cab for three seconds, then it nudges through.
    const yielding = car.creep <= 0 && soft.length ? clearance(car, soft, lookahead) : Infinity;
    if (yielding < hard && yielding < 1 && car.speed < 0.2 && throttle > 0) car.heldBySoft += dt;
    else car.heldBySoft = 0;
    if (car.heldBySoft > 3) {
      car.heldBySoft = 0;
      car.creep = 15;
    }
    const free = Math.min(hard, yielding);
    const interlock = Math.sqrt(2 * decelMps2 * 1.6 * Math.max(0, free - 0.2));
    car.blocked = interlock < car.speed + 0.01 && free < brakingDistance + 4;
    car.speed = Math.min(car.speed, interlock);
    if (car.creep > 0) car.speed = Math.min(car.speed, 1.4);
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
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    cumulative.push(cumulative[i - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
  }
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
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      let l = Math.hypot(dx, dz);
      if (l <= 1e-9) {
        let before = lo;
        while (before > 0) {
          const from = points[before - 1]!;
          const to = points[before]!;
          dx = to.x - from.x;
          dz = to.z - from.z;
          l = Math.hypot(dx, dz);
          if (l > 1e-9) break;
          before -= 1;
        }
        if (l <= 1e-9) {
          let after = hi;
          while (after < points.length - 1) {
            const from = points[after]!;
            const to = points[after + 1]!;
            dx = to.x - from.x;
            dz = to.z - from.z;
            l = Math.hypot(dx, dz);
            if (l > 1e-9) break;
            after += 1;
          }
        }
      }
      if (l <= 1e-9) return { x: a.x, z: a.z, tx: 0, tz: 0 };
      return {
        x: a.x + dx * t,
        z: a.z + dz * t,
        tx: dx / l,
        tz: dz / l,
      };
    },
  };
}
