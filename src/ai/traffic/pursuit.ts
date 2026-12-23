import type { RoadEdge, RoadGraph, Vec2, Vec3, Vehicle, VehicleSystem } from "../../contracts";
import { isDrivableRoad, stopSpeedMps, wrapAngle } from "./model";
import { createSeededRandom } from "./system";
import type { TrafficObstacle } from "./types";

/**
 * Police cars that chase one target over the street graph. They take the
 * shortest way there, ignore one-way signs and lights, swerve round other cars,
 * back out when they are stuck, and stop beside a target that has stopped.
 * This is a game: it models no real force, tactics or data.
 */
export interface PursuitTarget {
  readonly position: Vec3;
  readonly velocity: Vec2;
  readonly onFoot: boolean;
}

export interface PursuitOptions {
  readonly graph: RoadGraph;
  readonly vehicles: Pick<VehicleSystem, "spawn" | "despawn" | "get">;
  /** True where the player would see a car appear or vanish. */
  readonly visible?: (position: Vec3) => boolean;
  /** False when a wall stands between two points. Without it nothing blocks the view. */
  readonly clearLine?: (from: Vec3, to: Vec3) => boolean;
  readonly seed?: number;
  readonly idPrefix?: string;
}

export interface PursuitState {
  readonly units: readonly {
    readonly id: string;
    readonly position: Vec3;
    readonly heading: number;
    readonly speedMps: number;
    readonly sees: boolean;
  }[];
  /** A unit can see the target. */
  readonly sighted: boolean;
  /** 0 to 1; at 1 the target is caught. */
  readonly arrest: number;
}

export interface PursuitSystem {
  readonly state: PursuitState;
  owns(id: string): boolean;
  /** Without a target, or with no units wanted, the chase ends and the cars leave unseen. */
  update(
    deltaSeconds: number,
    target: PursuitTarget | undefined,
    units: number,
    obstacles?: readonly TrafficObstacle[],
  ): PursuitState;
  /** Hands a car over to whoever takes it, without despawning it. */
  release(id: string): boolean;
  dispose(): void;
}

/** Streets this far from the target are considered. */
const FIELD_M = 480;
const FIELD_SECONDS = 0.8;
const ROUTE_SECONDS = 0.4;
const SPAWN_SECONDS = 2.4;
const SPAWN_NEAR_M = 70;
const SPAWN_FAR_M = 190;
/** With nowhere hidden left, a car may appear this far off after a wait. */
const OPEN_SPAWN_M = 140;
const OPEN_SPAWN_SECONDS = 7;
const LOST_M = 380;
const SIGHT_M = 80;
/** Within this distance and in plain view a unit leaves the streets and drives at the target. */
const DIRECT_M = 32;
/** The same for a target on foot, who may be out in the middle of a square. */
const DIRECT_ON_FOOT_M = 60;
const ARREST_SECONDS = 2.6;
const ARREST_M = 9;
const BRAKING = 4.5;
const CAR_HALF_WIDTH_M = 1.15;
/** Turns to try, in radians, when something stands in the way. */
const SWERVES = [0.2, 0.4, 0.65, 0.9, 1.2, 1.5] as const;

interface Unit {
  readonly id: string;
  readonly vehicle: Vehicle;
  path: Vec2[];
  routeSeconds: number;
  sees: boolean;
  /** Heading straight for the target instead of along the streets. */
  direct: boolean;
  /** Which way it last swerved: 1 left, -1 right. */
  side: number;
  stuckSeconds: number;
  reverseSeconds: number;
  /** Time without getting anywhere; past the limit the unit is replaced. */
  idleSeconds: number;
}

interface Field {
  readonly edges: readonly RoadEdge[];
  /** Metres to the target from each node, and the street to take. */
  readonly nodes: ReadonlyMap<string, { readonly cost: number; readonly via?: RoadEdge }>;
  readonly goal: { readonly edge: RoadEdge; readonly along: number; readonly point: Vec2 };
}

const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Nearest point on a street, how far along it lies and how far away it is. */
function project(points: readonly Vec2[], { x, z }: Vec2) {
  let best = { away: Infinity, along: 0, point: points[0] as Vec2, segment: 0 };
  let start = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    const t = length ? clamp(((x - a.x) * dx + (z - a.z) * dz) / length ** 2, 0, 1) : 0;
    const point = { x: a.x + dx * t, z: a.z + dz * t };
    const away = Math.hypot(point.x - x, point.z - z);
    if (away < best.away) best = { away, along: start + t * length, point, segment: index };
    start += length;
  }
  return { ...best, length: start };
}

function nearestEdge(edges: readonly RoadEdge[], at: Vec2) {
  let best: ({ edge: RoadEdge } & ReturnType<typeof project>) | undefined;
  for (const edge of edges) {
    const found = project(edge.points, at);
    if (!best || found.away < best.away) best = { edge, ...found };
  }
  return best;
}

/** Shortest distances from every street near the target, both ways along each. */
function measure(graph: RoadGraph, target: Vec2): Field | undefined {
  const edges: RoadEdge[] = [];
  for (const edge of graph.edges.values()) {
    const first = edge.points[0];
    if (!first || !isDrivableRoad(edge.class) || distance(first, target) > FIELD_M) continue;
    edges.push(edge);
  }
  const goal = nearestEdge(edges, target);
  if (!goal) return undefined;
  const links = new Map<string, { edge: RoadEdge; length: number }[]>();
  for (const edge of edges) {
    let length = 0;
    for (let index = 1; index < edge.points.length; index += 1)
      length += distance(edge.points[index - 1]!, edge.points[index]!);
    for (const node of [edge.from, edge.to]) {
      const list = links.get(node);
      if (list) list.push({ edge, length });
      else links.set(node, [{ edge, length }]);
    }
  }
  const nodes = new Map<string, { cost: number; via?: RoadEdge }>();
  const settled = new Set<string>();
  const heap: { node: string; cost: number }[] = [];
  const push = (node: string, cost: number, via?: RoadEdge) => {
    const known = nodes.get(node);
    if (known && known.cost <= cost) return;
    nodes.set(node, via ? { cost, via } : { cost });
    let at = heap.push({ node, cost }) - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (heap[parent]!.cost <= heap[at]!.cost) break;
      [heap[parent], heap[at]] = [heap[at]!, heap[parent]!];
      at = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (!top || !last || heap.length === 0) return top;
    heap[0] = last;
    for (let at = 0; ;) {
      const left = at * 2 + 1;
      const right = left + 1;
      let least = at;
      if (left < heap.length && heap[left]!.cost < heap[least]!.cost) least = left;
      if (right < heap.length && heap[right]!.cost < heap[least]!.cost) least = right;
      if (least === at) return top;
      [heap[least], heap[at]] = [heap[at]!, heap[least]!];
      at = least;
    }
  };
  push(goal.edge.from, goal.along);
  push(goal.edge.to, goal.length - goal.along);
  for (let next = pop(); next; next = pop()) {
    if (settled.has(next.node)) continue;
    settled.add(next.node);
    for (const { edge, length } of links.get(next.node) ?? []) {
      const other = edge.from === next.node ? edge.to : edge.from;
      if (!settled.has(other)) push(other, next.cost + length, edge);
    }
  }
  return { edges, nodes, goal };
}

/** The way from a spot to the target, as points on the ground. */
function routeFrom(field: Field, from: Vec2): Vec2[] {
  const { nodes, goal } = field;
  const start = nearestEdge(field.edges, from);
  if (!start) return [goal.point];
  const { edge, along, length, segment, point } = start;
  if (edge === goal.edge) {
    const between =
      along <= goal.along
        ? edge.points.slice(segment, project(edge.points, goal.point).segment)
        : edge.points.slice(project(edge.points, goal.point).segment, segment).reverse();
    return [point, ...between, goal.point];
  }
  const back = (nodes.get(edge.from)?.cost ?? Infinity) + along;
  const on = (nodes.get(edge.to)?.cost ?? Infinity) + length - along;
  if (!Number.isFinite(Math.min(back, on))) return [point];
  const path: Vec2[] = [point];
  path.push(...(on <= back ? edge.points.slice(segment) : edge.points.slice(0, segment).reverse()));
  let node = on <= back ? edge.to : edge.from;
  for (let guard = 0; guard < 400; guard += 1) {
    const via = nodes.get(node)?.via;
    if (!via) break;
    const forward = via.from === node;
    path.push(...(forward ? via.points : [...via.points].reverse()).slice(1));
    node = forward ? via.to : via.from;
  }
  const { points } = goal.edge;
  const { segment: stop } = project(points, goal.point);
  path.push(...(node === goal.edge.from ? points.slice(1, stop) : points.slice(stop).reverse()));
  path.push(goal.point);
  return path;
}

/** Walks a path from its start. */
function pointAlong(path: readonly Vec2[], metres: number): Vec2 {
  let left = metres;
  for (let index = 1; index < path.length; index += 1) {
    const a = path[index - 1]!;
    const b = path[index]!;
    const length = distance(a, b);
    if (length >= left && length > 1e-6) {
      const t = left / length;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    left -= length;
  }
  return path[path.length - 1]!;
}

export function createPursuit(options: PursuitOptions): PursuitSystem {
  const { graph, vehicles } = options;
  const random = createSeededRandom(options.seed ?? 0x9011ce);
  const prefix = options.idPrefix ?? "patrol";
  const units = new Map<string, Unit>();
  let counter = 0;
  let field: Field | undefined;
  let fieldSeconds = 0;
  let spawnSeconds = 0;
  let waited = 0;
  let arrest = 0;
  let sighted = false;

  const sees = (from: Vec3, to: Vec3) =>
    distance(from, to) < SIGHT_M &&
    (options.clearLine?.({ ...from, y: from.y + 1.3 }, { ...to, y: to.y + 1.1 }) ?? true);

  function remove(id: string) {
    if (units.delete(id)) vehicles.despawn(id);
  }

  function trySpawn(target: PursuitTarget, obstacles: readonly TrafficObstacle[]): boolean {
    if (!field) return false;
    const spots: { position: Vec3; heading: number }[] = [];
    for (const [id, { via }] of field.nodes) {
      const node = graph.nodes.get(id);
      if (!node || !via) continue;
      const away = distance(node.position, target.position);
      if (away < SPAWN_NEAR_M || away > SPAWN_FAR_M) continue;
      const ordered = via.from === id ? via.points : [...via.points].reverse();
      const on = pointAlong(ordered, 5);
      const ahead = pointAlong(ordered, 9);
      if (distance(on, ahead) < 1) continue;
      spots.push({
        position: { x: on.x, y: ordered[0]!.y, z: on.z },
        heading: Math.atan2(-(ahead.x - on.x), -(ahead.z - on.z)),
      });
    }
    const open = waited > OPEN_SPAWN_SECONDS;
    for (let attempt = 0; attempt < 24 && spots.length; attempt += 1) {
      const [spot] = spots.splice(Math.floor(random() * spots.length), 1);
      if (!spot) break;
      const { position, heading } = spot;
      const hidden = !options.visible?.(position);
      if (!hidden && !(open && distance(position, target.position) > OPEN_SPAWN_M)) continue;
      if (obstacles.some((other) => distance(other.position, position) < 8)) continue;
      if ([...units.values()].some(({ vehicle }) => distance(vehicle.state.position, position) < 9))
        continue;
      let id: string;
      do id = `${prefix}-${counter++}`;
      while (vehicles.get(id));
      const vehicle = vehicles.spawn({ id, type: "police", position, heading });
      units.set(id, {
        id,
        vehicle,
        path: [],
        routeSeconds: 0,
        sees: false,
        direct: false,
        side: 1,
        stuckSeconds: 0,
        reverseSeconds: 0,
        idleSeconds: 0,
      });
      return true;
    }
    return false;
  }

  function drive(
    unit: Unit,
    delta: number,
    target: PursuitTarget,
    strength: number,
    obstacles: readonly TrafficObstacle[],
  ) {
    const { vehicle } = unit;
    const { position, heading, speedMps } = vehicle.state;
    const speed = Math.max(0, speedMps);
    const away = distance(position, target.position);
    const pace = Math.hypot(target.velocity.x, target.velocity.z);

    unit.routeSeconds -= delta;
    if (unit.routeSeconds <= 0) {
      unit.routeSeconds += ROUTE_SECONDS;
      unit.sees = sees(position, target.position);
      const lead = Math.min(1, away / 30);
      unit.direct = unit.sees && away < (target.onFoot ? DIRECT_ON_FOOT_M : DIRECT_M);
      unit.path = unit.direct
        ? [
            position,
            {
              x: target.position.x + target.velocity.x * lead,
              z: target.position.z + target.velocity.z * lead,
            },
          ]
        : field
          ? routeFrom(field, position)
          : [target.position];
    }
    // Drop the part of the path that is already behind.
    if (unit.path.length > 1) {
      const { segment, point } = project(unit.path, position);
      unit.path = [point, ...unit.path.slice(segment)];
    }

    let desired = 19 + 1.8 * strength;
    let turnBefore: number | undefined;
    for (let ahead = 0; ahead <= 48 && unit.path.length > 1; ahead += 6) {
      const a = pointAlong(unit.path, ahead);
      const b = pointAlong(unit.path, ahead + 6);
      if (distance(a, b) < 0.5) break;
      const bearing = Math.atan2(-(b.x - a.x), -(b.z - a.z));
      const turn = Math.abs(wrapAngle(bearing - (turnBefore ?? heading)));
      turnBefore = bearing;
      if (turn < 0.22) continue;
      const corner = Math.max(4.2, 15 - turn * 9);
      desired = Math.min(desired, Math.sqrt(corner ** 2 + 2 * BRAKING * Math.max(0, ahead - 4)));
    }
    // Come to rest beside a target that has stopped, rather than through it.
    if (away < 60 && pace < 4)
      desired = Math.min(
        desired,
        stopSpeedMps(away - (target.onFoot ? 5.5 : 6), BRAKING) + pace * 0.8,
      );
    else if (away < 14) desired = Math.min(desired, pace + 5);
    // A target in an alley is out of reach: wait where the street comes closest.
    if (!unit.direct) {
      let left = 0;
      for (let index = 1; index < unit.path.length; index += 1)
        left += distance(unit.path[index - 1]!, unit.path[index]!);
      desired = Math.min(desired, stopSpeedMps(left - 1, BRAKING) + pace * 0.8);
    }

    const aim = pointAlong(unit.path, clamp(4 + speed * 0.55, 4, 15));
    let bearing = Math.atan2(-(aim.x - position.x), -(aim.z - position.z));
    const others = [...units.values()]
      .filter((other) => other !== unit)
      .map((other) => ({ position: other.vehicle.state.position, radiusM: 1.3 }));
    const around = [...obstacles, ...others].filter(
      ({ position: spot }) =>
        Math.abs(spot.y - position.y) < 3.5 &&
        distance(spot, position) > 0.1 &&
        distance(spot, target.position) > 2,
    );
    const reach = Math.min(7 + speed * 1.1, Math.max(0, away - 3));
    /** Metres that are free of cars and people in a direction. */
    const free = (direction: number) => {
      const sin = Math.sin(direction);
      const cos = Math.cos(direction);
      let room = reach;
      for (const { position: spot, radiusM } of around) {
        const dx = spot.x - position.x;
        const dz = spot.z - position.z;
        const ahead = -sin * dx - cos * dz;
        const aside = Math.abs(cos * dx - sin * dz);
        if (ahead > 0.5 && aside < radiusM + CAR_HALF_WIDTH_M) room = Math.min(room, ahead);
      }
      return room;
    };
    const straight = free(bearing);
    if (straight < reach) {
      // Take the smallest turn that clears it, trying the side chosen last time first.
      let best = { direction: bearing, room: straight, side: unit.side };
      search: for (const turn of SWERVES) {
        for (const side of [unit.side, -unit.side]) {
          const direction = bearing + side * turn;
          let room = free(direction);
          const wall = Math.min(room, 7);
          if (options.clearLine) {
            const end = {
              x: position.x - Math.sin(direction) * wall,
              y: position.y + 0.6,
              z: position.z - Math.cos(direction) * wall,
            };
            if (!options.clearLine({ ...position, y: position.y + 0.6 }, end)) room = 0;
          }
          if (room > best.room + 0.5) best = { direction, room, side };
          if (room >= reach) break search;
        }
      }
      bearing = best.direction;
      unit.side = best.side;
      desired = Math.min(desired, best.room < 5 ? 2 : straight < 8 ? 5 : Math.max(6, speed * 0.85));
    }

    const steering = clamp(-wrapAngle(bearing - heading) * 1.9, -1, 1);
    if (unit.reverseSeconds > 0) {
      unit.reverseSeconds -= delta;
      vehicle.setInputs({
        throttle: speedMps > -4 ? -1 : 0,
        steering: -Math.sign(steering || 1),
        brake: 0,
        handbrake: false,
        horn: false,
      });
    } else {
      const gap = desired - speed;
      vehicle.setInputs({
        throttle: desired > 0.4 && gap > 0.1 ? Math.min(1, gap * 0.6) : 0,
        steering,
        brake: desired <= 0.4 ? 0.8 : gap < -0.2 ? Math.min(1, -gap * 0.5) : 0,
        handbrake: false,
        horn: false,
      });
    }
    vehicle.step(delta);

    const held = desired >= 1.5 && Math.abs(speedMps) < 0.9;
    unit.stuckSeconds = held ? unit.stuckSeconds + delta : 0;
    unit.idleSeconds =
      desired >= 1.5 && Math.abs(speedMps) < 2.5
        ? unit.idleSeconds + delta
        : Math.max(0, unit.idleSeconds - delta);
    if (unit.stuckSeconds > 1 && unit.reverseSeconds <= 0) {
      unit.reverseSeconds = 2;
      unit.stuckSeconds = 0;
    }
  }

  function snapshot(): PursuitState {
    return {
      units: [...units.values()].map(({ id, vehicle, sees: inView }) => ({
        id,
        position: vehicle.state.position,
        heading: vehicle.state.heading,
        speedMps: vehicle.state.speedMps,
        sees: inView,
      })),
      sighted,
      arrest,
    };
  }

  return {
    get state() {
      return snapshot();
    },
    owns: (id) => units.has(id),
    update(deltaSeconds, target, wanted, obstacles = []) {
      if (!(deltaSeconds > 0)) return snapshot();
      const delta = Math.min(deltaSeconds, 0.25);
      if (!target || wanted <= 0) {
        // Stood down: pull up, then leave once nobody is looking.
        sighted = false;
        arrest = 0;
        spawnSeconds = SPAWN_SECONDS;
        waited = 0;
        for (const { id, vehicle } of [...units.values()]) {
          vehicle.setInputs({
            throttle: 0,
            steering: 0,
            brake: 0.6,
            handbrake: false,
            horn: false,
          });
          vehicle.step(delta);
          if (!options.visible?.(vehicle.state.position)) remove(id);
        }
        return snapshot();
      }
      fieldSeconds -= delta;
      if (fieldSeconds <= 0) {
        fieldSeconds = FIELD_SECONDS;
        field = measure(graph, target.position);
      }
      for (const unit of [...units.values()]) {
        const { position } = unit.vehicle.state;
        const away = distance(position, target.position);
        const hidden = !options.visible?.(position);
        if (away > LOST_M || (hidden && (unit.idleSeconds > 9 || units.size > wanted)))
          remove(unit.id);
      }
      spawnSeconds -= delta;
      if (units.size < wanted) {
        waited += delta;
        if (spawnSeconds <= 0 && trySpawn(target, obstacles)) {
          spawnSeconds = SPAWN_SECONDS;
          waited = 0;
        }
      }
      for (const unit of units.values()) drive(unit, delta, target, wanted, obstacles);

      sighted = [...units.values()].some((unit) => unit.sees);
      const pace = Math.hypot(target.velocity.x, target.velocity.z);
      const held =
        pace < (target.onFoot ? 2.2 : 1.2) &&
        [...units.values()].some(
          ({ sees: inView, vehicle }) =>
            inView &&
            Math.abs(vehicle.state.speedMps) < 3 &&
            distance(vehicle.state.position, target.position) < ARREST_M,
        );
      arrest = clamp(arrest + (held ? delta / ARREST_SECONDS : -delta / 1.5), 0, 1);
      return snapshot();
    },
    release: (id) => units.delete(id),
    dispose() {
      for (const id of [...units.keys()]) remove(id);
    },
  };
}
