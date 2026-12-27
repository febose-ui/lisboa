import type {
  NavData,
  Pedestrian,
  PedestrianActivity,
  PedestrianSpawn,
  PedestrianState,
  PedestrianSystem,
  Vec2,
  Vec3,
} from "../../contracts";
import { createLocalNavGraph, type LocalNavGraph } from "./nav";
import { createSeededRandom } from "./random";

export interface PedestrianSystemOptions {
  /** Injected local walk graph. The lead supplies one chunk's `navData`, not the city. */
  readonly navData?: NavData;
  /** Pre-built graph, takes precedence over `navData`. */
  readonly nav?: LocalNavGraph;
  readonly groundHeight?: (x: number, z: number) => number | undefined;
  readonly maxPedestrians?: number;
  readonly seed?: number;
  readonly walkSpeedMps?: number;
  readonly runSpeedMps?: number;
  /** A hazard within this radius makes an idle or walking pedestrian react. */
  readonly reactionRadiusM?: number;
  readonly reactionSeconds?: number;
  readonly hazardCooldownSeconds?: number;
  readonly wanderIdleSeconds?: number;
  readonly spawnIdPrefix?: string;
  /** Called at the kerb, before a pedestrian enters a marked graph crossing. */
  readonly canCross?: (point: Vec3) => boolean;
  /** Open ground a walker may step aside onto; walls and water are not. */
  readonly clear?: (point: Vec2) => boolean;
  /** Largest distance people keep to the right of their path. */
  readonly keepRightM?: number;
  /** Distance people keep from each other, centre to centre. */
  readonly personalSpaceM?: number;
  /** Fraction by which one person's pace differs from the next. */
  readonly paceVariation?: number;
}

/** Where a path carries on in the graph of a neighbouring tile. */
export interface PedestrianExit {
  readonly to: PedestrianSimulation;
  readonly nodeId: string;
}

/**
 * A car footprint pedestrians must keep out of: centre, heading (0 faces −Z)
 * and half extents in metres.
 */
export interface PedestrianObstacle {
  readonly position: Vec3;
  readonly heading: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  /** Metres of track or road in front that people clear before it arrives. */
  readonly ahead?: number;
}

/** Body radius kept clear of a car's bodywork. */
export const PEDESTRIAN_CLEARANCE_M = 0.4;
/** Seconds spent pressed against a car before a walker gives up the route. */
const BLOCKED_REROUTE_SECONDS = 2.2;
/** Pace of a step aside, for someone in the way or for a tram on its way. */
const SIDESTEP_MPS = 0.9;
const HURRIED_SIDESTEP_MPS = 1.7;
/** Room people leave a stranger to the crowd, such as the player, and the least they put up with. */
const STRANGER_ROOM_M = 0.9;
const STRANGER_REACH_M = 0.5;
/** People start to make room at this many times the distance they want to keep. */
const SIGHT_ROOMS = 2.4;
/** People look out for each other this often. */
const LOOK_SECONDS = 0.08;
/** Links in one walk before a pause. */
const STROLL_HOPS = { min: 5, spread: 11 };
/** A person this close to the tram is through the door. */
const DOOR_REACH_M = 1.5;
const BOARDING_PACE_MPS = 1.7;
const BOARDING_SECONDS = 5;

/**
 * Push a point out of every obstacle footprint grown by `clearance`, along the
 * axis of least penetration. Returns the corrected point, or undefined when
 * the point was already clear.
 */
export function clearOfObstacles(
  point: Vec3,
  obstacles: readonly PedestrianObstacle[],
  clearance = PEDESTRIAN_CLEARANCE_M,
): Vec3 | undefined {
  let x = point.x;
  let z = point.z;
  let moved = false;
  // Two passes settle a point squeezed between two parked cars.
  for (let pass = 0; pass < 2; pass++) {
    for (const car of obstacles) {
      if (Math.abs(car.position.y - point.y) > 2.5) continue;
      const dx = x - car.position.x;
      const dz = z - car.position.z;
      const reach = car.halfLength + car.halfWidth + clearance;
      if (dx * dx + dz * dz > reach * reach) continue;
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      const along = dx * fx + dz * fz;
      const across = dx * -fz + dz * fx;
      const hl = car.halfLength + clearance;
      const hw = car.halfWidth + clearance;
      const outAlong = hl - Math.abs(along);
      const outAcross = hw - Math.abs(across);
      if (outAlong <= 0 || outAcross <= 0) continue;
      let a = along;
      let c = across;
      if (outAcross <= outAlong) c = Math.sign(across || 1) * (hw + 1e-3);
      else a = Math.sign(along || 1) * (hl + 1e-3);
      x = car.position.x + a * fx + c * -fz;
      z = car.position.z + a * fz + c * fx;
      moved = true;
    }
  }
  return moved ? { x, y: point.y, z } : undefined;
}

export interface PedestrianMetrics {
  readonly population: number;
  readonly walking: number;
  readonly idle: number;
  readonly reacting: number;
  readonly riding: number;
  readonly pathsRequested: number;
  readonly reactions: number;
  readonly updates: number;
  readonly lastUpdateMs: number;
  readonly totalUpdateMs: number;
}

export interface PedestrianSimulation extends PedestrianSystem {
  readonly nav: LocalNavGraph;
  readonly maxPedestrians: number;
  readonly population: number;
  readonly bounds: LocalNavGraph["bounds"];
  agents(): Iterable<Pedestrian>;
  crossers(): Iterable<Pedestrian>;
  /** Advances every agent and the hazard reaction check in one call. */
  update(deltaSeconds: number): void;
  /** Startles every agent inside the radius; returns how many reacted. */
  reactTo(position: Vec3, radius?: number): number;
  strike(id: string, from: Vec3): boolean;
  /** Cars, trams or other moving hazards near the crowd. */
  setHazards(positions: readonly Vec3[]): void;
  /** Car footprints, moving or parked, that walkers must go around. */
  setObstacles(obstacles: readonly PedestrianObstacle[]): void;
  /** People who are not in any crowd, such as the player on foot, to walk round. */
  setStrangers(positions: readonly Vec3[]): void;
  /** With a position, a rider is seen walking up to the vehicle there. */
  setRiding(id: string, riding: boolean, position?: Vec3): boolean;
  /** Everyone as they appear in the street, including riders on their way to the door. */
  figures(): Iterable<{ readonly state: PedestrianState }>;
  /** Nodes where people walk on into a neighbouring graph. */
  setExits(exits: ReadonlyMap<string, PedestrianExit>): void;
  /** Takes over a walker who arrives from a neighbouring graph; false when full. */
  receive(person: Pedestrian, nodeId: string): boolean;
  spawnCrowd(count: number, options?: { readonly wander?: boolean }): readonly Pedestrian[];
  /** Places a deterministic waiting group, for example at a tram stop. */
  spawnQueue(
    center: Vec3,
    count: number,
    options?: {
      readonly radius?: number;
      readonly wander?: boolean;
      readonly idPrefix?: string;
    },
  ): readonly Pedestrian[];
  metrics(): PedestrianMetrics;
  clear(): void;
}

const ZERO_VELOCITY: Vec3 = Object.freeze({ x: 0, y: 0, z: 0 });
const EPSILON = 1e-6;
type WalkStep = Vec3 & { readonly crossing?: Vec3 };

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** What a walker shares with everyone on the same graph. */
interface Home {
  readonly nav: LocalNavGraph;
  readonly random: () => number;
  readonly canCross: NonNullable<PedestrianSystemOptions["canCross"]>;
  readonly obstacles: () => readonly PedestrianObstacle[];
  readonly exits: () => ReadonlyMap<string, PedestrianExit>;
  readonly others: ReadonlyMap<string, LocalPedestrian>;
  readonly strangers: () => readonly Vec3[];
  readonly groundHeight: PedestrianSystemOptions["groundHeight"];
  readonly clear: PedestrianSystemOptions["clear"];
  readonly keepRight: number;
  readonly space: number;
}

function hashShare(id: string, salt: number): number {
  let hash = salt;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

class LocalPedestrian implements Pedestrian {
  readonly id: string;
  private current: PedestrianState;
  private waypoints: WalkStep[] = [];
  private crossing: WalkStep | undefined;
  private reactRemaining = 0;
  private staggerRemaining = 0;
  private idleRemaining = 0;
  private riding = false;
  private hazardCooldown = 0;
  private readonly wander: boolean;
  private home: Home;
  /** Node of the current walk's end, when the walk leads out of this graph. */
  private exitNode: string | undefined;
  /** Sidestep from the path, for keeping right and letting others by. */
  private readonly aside = { x: 0, z: 0 };
  private readonly asideGoal = { x: 0, z: 0 };
  /** Seconds until this walker next looks round for others. */
  private nextLook = 0;
  /** Quick steps, for someone who does not step aside in return. */
  private hurried = false;
  private readonly lane: number;
  private door: { at: Vec3; to: Vec3; heading: number; seconds: number } | undefined;
  private readonly walkSpeed: number;
  private readonly runSpeed: number;
  private readonly reactionSeconds: number;
  private readonly wanderIdleSeconds: number;
  private pathsRequested = 0;
  private blockedSeconds = 0;

  constructor(
    spawn: PedestrianSpawn,
    home: Home,
    options: {
      readonly wander: boolean;
      readonly walkSpeed: number;
      readonly runSpeed: number;
      readonly reactionSeconds: number;
      readonly wanderIdleSeconds: number;
      readonly paceVariation: number;
    },
  ) {
    this.id = spawn.id;
    this.home = home;
    this.lane = 0.35 + 0.65 * hashShare(spawn.id, 104729);
    this.nextLook = this.lane * LOOK_SECONDS;
    this.wander = options.wander;
    this.walkSpeed =
      options.walkSpeed * (1 + options.paceVariation * (hashShare(spawn.id, 7919) * 2 - 1));
    this.runSpeed = options.runSpeed;
    this.reactionSeconds = options.reactionSeconds;
    this.wanderIdleSeconds = options.wanderIdleSeconds;
    this.current = {
      id: spawn.id,
      position: { x: spawn.position.x, y: spawn.position.y, z: spawn.position.z },
      heading: spawn.heading,
      activity: "idle",
      velocity: { ...ZERO_VELOCITY },
    };
    this.idleRemaining = home.random() * options.wanderIdleSeconds;
  }

  /** The path position is exact; the person stands beside it. */
  get state(): PedestrianState {
    const { x, y, z } = this.current.position;
    return {
      ...this.current,
      velocity: { ...this.current.velocity },
      position: { x: x + this.aside.x, y, z: z + this.aside.z },
    };
  }

  /** As `state`, but a rider still on the way to the door is seen walking there. */
  get figure(): PedestrianState {
    const { door } = this;
    if (!door) return this.state;
    return {
      id: this.id,
      position: { ...door.at },
      heading: door.heading,
      activity: "walk",
      velocity: {
        x: -Math.sin(door.heading) * BOARDING_PACE_MPS,
        y: 0,
        z: -Math.cos(door.heading) * BOARDING_PACE_MPS,
      },
    };
  }

  private get nav() {
    return this.home.nav;
  }

  /** The exit this walker stands at, having walked out to it. */
  get exit(): PedestrianExit | undefined {
    if (this.exitNode === undefined || this.waypoints.length > 0 || this.riding) return undefined;
    return this.home.exits().get(this.exitNode);
  }

  /** Someone who cannot leave after all turns back from the edge. */
  stay(): void {
    this.exitNode = undefined;
  }

  /** Carries on along the neighbouring graph without breaking step. */
  enter(home: Home, nodeId: string): void {
    this.home = home;
    this.exitNode = undefined;
    this.crossing = undefined;
    this.stroll(nodeId, true);
  }

  get isRiding(): boolean {
    return this.riding;
  }

  get pathRequestCount(): number {
    return this.pathsRequested;
  }

  get isReacting(): boolean {
    return this.reactRemaining > 0;
  }

  get isCrossing(): boolean {
    return this.crossing !== undefined && this.crossing === this.waypoints[0];
  }

  canAutoReact(): boolean {
    return !this.riding && !this.isCrossing && this.hazardCooldown <= 0 && this.reactRemaining <= 0;
  }

  setDestination(destination: Vec3 | null): void {
    if (this.riding) return;
    this.exitNode = undefined;
    if (!destination) {
      this.waypoints = [];
      this.setActivity("idle");
      this.current = { ...this.current, velocity: { ...ZERO_VELOCITY } };
      this.idleRemaining = this.wanderIdleSeconds;
      return;
    }
    this.routeTo(destination, false);
  }

  reactTo(position: Vec3, cooldownSeconds = 0.9): void {
    if (this.riding || this.staggerRemaining > 0) return;
    const dx = this.current.position.x - position.x;
    const dz = this.current.position.z - position.z;
    const distance = Math.hypot(dx, dz);
    const awayX = distance > EPSILON ? dx / distance : Math.sin(this.current.heading);
    const awayZ = distance > EPSILON ? dz / distance : Math.cos(this.current.heading);
    this.exitNode = undefined;
    const fleeDistance = 14 + this.home.random() * 8;
    const desired = {
      x: this.current.position.x + awayX * fleeDistance,
      y: this.current.position.y,
      z: this.current.position.z + awayZ * fleeDistance,
    };
    const goal = this.nav.nearest(desired, 30) ?? this.nav.nearest(this.current.position, 30);
    this.hazardCooldown = Math.max(0, cooldownSeconds);
    const start = this.nav.nearest(this.current.position);
    if (goal && (!start || goal.id !== start.id)) {
      this.routeTo(goal.position, true);
      return;
    }
    // On the plaza rim the nearest node is often the current one. Pick the
    // neighbour that points furthest away from the hazard instead.
    if (start) {
      let bestId: string | null = null;
      let bestScore = -Number.POSITIVE_INFINITY;
      for (const edge of this.nav.neighbours(start.id)) {
        const otherId = edge.from === start.id ? edge.to : edge.from;
        const other = this.nav.nodePosition(otherId);
        if (!other) continue;
        const score = awayX * (other.x - start.position.x) + awayZ * (other.z - start.position.z);
        if (score > bestScore) {
          bestScore = score;
          bestId = otherId;
        }
      }
      const target = bestId ? this.nav.nodePosition(bestId) : undefined;
      if (target) {
        this.routeTo(target, true);
        return;
      }
    }
    this.setActivity("react");
    this.reactRemaining = this.reactionSeconds;
  }

  strike(from: Vec3): boolean {
    if (this.riding || this.staggerRemaining > 0) return false;
    this.reactTo(from, 1.8);
    this.staggerRemaining = 0.38;
    const position = this.current.position;
    this.current = {
      ...this.current,
      heading: Math.atan2(position.x - from.x, position.z - from.z),
      activity: "stumble",
      velocity: ZERO_VELOCITY,
    };
    return true;
  }

  step(deltaSeconds: number): void {
    const before = this.current.position;
    this.advance(deltaSeconds);
    if (this.riding) {
      this.approachDoor(Math.max(0, finite(deltaSeconds, 0)));
      return;
    }
    this.stepAside(Math.max(0, finite(deltaSeconds, 0)));
    this.avoidObstacles(before, deltaSeconds);
    const { groundHeight } = this.home;
    if (groundHeight) {
      const { x, y, z } = this.current.position;
      const ground = groundHeight(x + this.aside.x, z + this.aside.z);
      if (ground !== undefined && ground !== y)
        this.current = { ...this.current, position: { x, y: ground, z } };
    }
  }

  private approachDoor(dt: number) {
    const { door } = this;
    if (!door) return;
    door.seconds += dt;
    const dx = door.to.x - door.at.x;
    const dz = door.to.z - door.at.z;
    const left = Math.hypot(dx, dz);
    const step = BOARDING_PACE_MPS * dt;
    if (left - step <= DOOR_REACH_M || door.seconds > BOARDING_SECONDS) {
      this.door = undefined;
      return;
    }
    const x = door.at.x + (dx / left) * step;
    const z = door.at.z + (dz / left) * step;
    door.at = { x, y: this.home.groundHeight?.(x, z) ?? door.at.y, z };
    door.heading = Math.atan2(-dx, -dz);
  }

  /** Where to stand beside the path: to the right, and clear of others. */
  private lookAround() {
    const { keepRight, space } = this.home;
    const { aside, asideGoal, current } = this;
    const moving = current.velocity.x !== 0 || current.velocity.z !== 0;
    const forwardX = -Math.sin(current.heading);
    const forwardZ = -Math.cos(current.heading);
    const rightX = -forwardZ;
    const rightZ = forwardX;
    const lane = moving ? keepRight * this.lane : 0;
    let goalX = rightX * lane;
    let goalZ = rightZ * lane;
    const x = current.position.x + aside.x;
    const z = current.position.z + aside.z;
    const sight = space * SIGHT_ROOMS;
    if (space)
      for (const other of this.home.others.values()) {
        const dx = other.current.position.x + other.aside.x - x;
        const dz = other.current.position.z + other.aside.z - z;
        const distanceSq = dx * dx + dz * dz;
        if (distanceSq >= sight * sight || other === this || other.riding) continue;
        if (Math.abs(other.current.position.y - current.position.y) > 1.5) continue;
        const ahead = dx * forwardX + dz * forwardZ;
        const across = dx * rightX + dz * rightZ;
        const first = this.id < other.id ? 1 : -1;
        if (moving && ahead > 0 && Math.abs(across) < space) {
          // Exactly head on, everyone passes on the right.
          const level = Math.abs(across) <= 0.02;
          const side = level ? (other.isWalkingAt(this) ? 1 : first) : -Math.sign(across);
          const room = (space - Math.abs(across)) * (1.3 - ahead / sight);
          goalX += rightX * side * room;
          goalZ += rightZ * side * room;
        } else if (distanceSq < space * space) {
          const distance = Math.sqrt(distanceSq);
          const away = (space - distance) / Math.max(distance, 0.05);
          const parting = distance < 0.05 ? first * space : 0;
          goalX += rightX * parting - dx * away;
          goalZ += rightZ * parting - dz * away;
        }
      }
    let widest = Math.max(keepRight, space);
    this.hurried = false;
    // A stranger makes no room in return, so the whole step falls to this walker.
    for (const stranger of this.home.strangers()) {
      const dx = stranger.x - x;
      const dz = stranger.z - z;
      if (Math.hypot(dx, dz) >= STRANGER_ROOM_M * SIGHT_ROOMS) continue;
      if (Math.abs(stranger.y - current.position.y) > 1.5) continue;
      this.hurried = true;
      widest = STRANGER_ROOM_M;
      const pathX = current.position.x - stranger.x;
      const pathZ = current.position.z - stranger.z;
      if (moving) {
        if (dx * forwardX + dz * forwardZ < -STRANGER_REACH_M) continue;
        const side = dx * rightX + dz * rightZ > 0.02 ? -1 : 1;
        const offset = goalX * rightX + goalZ * rightZ;
        const short = side * STRANGER_ROOM_M - (pathX * rightX + pathZ * rightZ) - offset;
        if (short * side <= 0) continue;
        goalX += rightX * short;
        goalZ += rightZ * short;
      } else {
        const distance = Math.hypot(pathX, pathZ);
        if (distance >= STRANGER_ROOM_M) continue;
        const share = STRANGER_ROOM_M / Math.max(distance, 0.05) - 1;
        goalX += distance < 0.05 ? rightX * STRANGER_ROOM_M : pathX * share;
        goalZ += distance < 0.05 ? rightZ * STRANGER_ROOM_M : pathZ * share;
      }
    }
    const reach = Math.max(1, Math.hypot(goalX, goalZ) / Math.max(EPSILON, widest));
    asideGoal.x = goalX / reach;
    asideGoal.z = goalZ / reach;
  }

  private stepAside(dt: number) {
    const { keepRight, space, clear } = this.home;
    const strangers = this.home.strangers();
    if (!keepRight && !space && !strangers.length && !this.aside.x && !this.aside.z) return;
    this.nextLook -= dt;
    if (this.nextLook <= 0) {
      this.nextLook = Math.max(0, this.nextLook + LOOK_SECONDS);
      this.lookAround();
    }
    const { aside, asideGoal } = this;
    const { x, z } = this.current.position;
    const pace = this.hurried ? HURRIED_SIDESTEP_MPS : SIDESTEP_MPS;
    const move = (toX: number, toZ: number) => {
      const dx = toX - aside.x;
      const dz = toZ - aside.z;
      const share = Math.min(1, (pace * dt) / Math.max(EPSILON, Math.hypot(dx, dz)));
      return { x: aside.x + dx * share, z: aside.z + dz * share };
    };
    const next = move(asideGoal.x, asideGoal.z);
    if (!clear || clear({ x: x + next.x, z: z + next.z })) Object.assign(aside, next);
    else if (!clear({ x: x + aside.x, z: z + aside.z })) Object.assign(aside, move(0, 0));
    // Someone who walks right into them pushes them back a little.
    for (const stranger of strangers) {
      if (Math.abs(stranger.y - this.current.position.y) > 1.5) continue;
      const dx = x + aside.x - stranger.x;
      const dz = z + aside.z - stranger.z;
      const distance = Math.hypot(dx, dz);
      if (distance >= STRANGER_REACH_M || distance < EPSILON) continue;
      const push = STRANGER_REACH_M / distance - 1;
      const pushed = { x: aside.x + dx * push, z: aside.z + dz * push };
      if (!clear || clear({ x: x + pushed.x, z: z + pushed.z })) Object.assign(aside, pushed);
    }
  }

  private isWalkingAt(other: LocalPedestrian) {
    const { velocity, position } = this.current;
    return (
      velocity.x * (other.current.position.x - position.x) +
        velocity.z * (other.current.position.z - position.z) >
      0
    );
  }

  /** Off the rails before the tram gets here, unless a wall is in the way. */
  private clearTheWay(obstacles: readonly PedestrianObstacle[], dt: number) {
    for (const { ahead = 0, position, heading, halfLength, halfWidth } of obstacles) {
      if (ahead <= 0) continue;
      const here = this.current.position;
      if (Math.abs(position.y - here.y) > 2.5) continue;
      const dx = here.x + this.aside.x - position.x;
      const dz = here.z + this.aside.z - position.z;
      const fx = -Math.sin(heading);
      const fz = -Math.cos(heading);
      const along = dx * fx + dz * fz;
      if (along < halfLength || along > halfLength + ahead) continue;
      const across = dx * -fz + dz * fx;
      const short = halfWidth + PEDESTRIAN_CLEARANCE_M + 0.15 - Math.abs(across);
      if (short <= 0) continue;
      const move = Math.min(short, HURRIED_SIDESTEP_MPS * dt) * (across < 0 ? -1 : 1);
      const x = here.x - fz * move;
      const z = here.z + fx * move;
      if (this.home.clear?.({ x: x + this.aside.x, z: z + this.aside.z }) === false) continue;
      this.current = { ...this.current, position: { x, y: here.y, z } };
    }
  }

  private avoidObstacles(before: Vec3, deltaSeconds: number) {
    const obstacles = this.home.obstacles();
    if (!obstacles.length) return;
    this.clearTheWay(obstacles, Math.max(0, finite(deltaSeconds, 0)));
    const { x, y, z } = this.current.position;
    const placed = clearOfObstacles({ x: x + this.aside.x, y, z: z + this.aside.z }, obstacles);
    if (!placed) {
      this.blockedSeconds = 0;
      return;
    }
    const clear = { x: placed.x - this.aside.x, y, z: placed.z - this.aside.z };
    // Slide round the car; if that makes no headway the route runs through it
    // (a car parked across the path), so drop the route and pick another.
    this.current = { ...this.current, position: clear };
    const progress = Math.hypot(clear.x - before.x, clear.z - before.z);
    const dt = Math.max(0, finite(deltaSeconds, 0));
    this.blockedSeconds = progress < 0.25 * dt ? this.blockedSeconds + dt : 0;
    if (this.blockedSeconds > BLOCKED_REROUTE_SECONDS && this.waypoints.length > 0) {
      this.blockedSeconds = 0;
      this.waypoints = [];
      this.exitNode = undefined;
      this.crossing = undefined;
      this.idleRemaining = 0.3 + this.home.random() * 0.6;
      this.current = { ...this.current, activity: "idle", velocity: { ...ZERO_VELOCITY } };
    }
  }

  private advance(deltaSeconds: number): void {
    const dt = Math.max(0, finite(deltaSeconds, 0));
    if (dt <= 0) return;
    this.hazardCooldown = Math.max(0, this.hazardCooldown - dt);
    if (this.riding) {
      if (this.current.activity !== "ride" || this.current.velocity.x !== 0) {
        this.current = {
          ...this.current,
          activity: "ride",
          velocity: { ...ZERO_VELOCITY },
        };
      }
      return;
    }
    if (this.staggerRemaining > 0) {
      this.staggerRemaining = Math.max(0, this.staggerRemaining - dt);
      if (this.staggerRemaining > 0) return;
      this.setActivity("react");
    }
    if (this.reactRemaining > 0) {
      this.reactRemaining = Math.max(0, this.reactRemaining - dt);
      if (this.reactRemaining === 0 && this.waypoints.length > 0) this.setActivity("walk");
      else if (this.reactRemaining === 0) this.setActivity("idle");
    }

    if (this.waypoints.length === 0) {
      if (this.current.activity !== "idle") {
        this.current = {
          ...this.current,
          activity: "idle",
          velocity: { ...ZERO_VELOCITY },
        };
      }
      if (!this.wander) return;
      this.idleRemaining -= dt;
      if (this.idleRemaining > 0) return;
      this.idleRemaining = this.wanderIdleSeconds * (0.6 + this.home.random() * 0.8);
      const nearest = this.nav.nearest(this.current.position);
      if (nearest) this.stroll(nearest.id, false);
      return;
    }

    const speed = this.current.activity === "react" ? this.runSpeed : this.walkSpeed;
    let budget = speed * dt;
    let lastDx = 0;
    let lastDz = 0;
    let guard = 0;
    while (budget > EPSILON && this.waypoints.length > 0 && guard < 64) {
      guard += 1;
      const target = this.waypoints[0];
      if (!target) break;
      if (target.crossing && target !== this.crossing) {
        if (!this.home.canCross(target.crossing)) {
          this.current = { ...this.current, activity: "idle", velocity: ZERO_VELOCITY };
          return;
        }
        this.crossing = target;
      }
      const dx = target.x - this.current.position.x;
      const dz = target.z - this.current.position.z;
      const distance = Math.hypot(dx, dz);
      if (distance <= EPSILON) {
        this.waypoints.shift();
        continue;
      }
      lastDx = dx;
      lastDz = dz;
      this.current = {
        ...this.current,
        heading: Math.atan2(-dx, -dz),
        velocity: {
          x: (dx / distance) * speed,
          y: 0,
          z: (dz / distance) * speed,
        },
      };
      if (distance <= budget) {
        this.current = {
          ...this.current,
          position: { x: target.x, y: target.y, z: target.z },
        };
        this.waypoints.shift();
        budget -= distance;
      } else {
        const ratio = budget / distance;
        this.current = {
          ...this.current,
          position: {
            x: this.current.position.x + dx * ratio,
            y: this.current.position.y + (target.y - this.current.position.y) * ratio,
            z: this.current.position.z + dz * ratio,
          },
        };
        budget = 0;
      }
    }
    if (this.waypoints.length === 0) {
      this.current = {
        ...this.current,
        activity: "idle",
        velocity: { ...ZERO_VELOCITY },
      };
      this.idleRemaining = this.wanderIdleSeconds * (0.4 + this.home.random() * 0.8);
    } else if (this.current.activity !== "react" && (lastDx !== 0 || lastDz !== 0)) {
      if (this.current.activity !== "walk") this.setActivity("walk");
    }
  }

  beginRide(position?: Vec3): void {
    const { position: at, heading } = this.state;
    this.door = position && { at, to: position, heading, seconds: 0 };
    this.riding = true;
    this.exitNode = undefined;
    this.crossing = undefined;
    this.waypoints = [];
    this.reactRemaining = 0;
    this.staggerRemaining = 0;
    this.current = {
      ...this.current,
      activity: "ride",
      velocity: { ...ZERO_VELOCITY },
    };
  }

  endRide(position?: Vec3): void {
    this.riding = false;
    this.door = undefined;
    if (position) this.aside.x = this.aside.z = 0;
    this.waypoints = [];
    this.reactRemaining = 0;
    this.idleRemaining = this.wanderIdleSeconds * (0.4 + this.home.random() * 0.8);
    this.current = {
      ...this.current,
      position: position
        ? { x: position.x, y: position.y, z: position.z }
        : { ...this.current.position },
      activity: "idle",
      velocity: { ...ZERO_VELOCITY },
    };
  }

  private routeTo(destination: Vec3, reacting: boolean): void {
    const start = this.nav.nearest(this.current.position);
    const goal = this.nav.nearest(destination);
    if (!start || !goal) {
      this.waypoints = [];
      this.current = { ...this.current, velocity: { ...ZERO_VELOCITY } };
      this.setActivity(reacting ? "react" : "idle");
      if (reacting) this.reactRemaining = this.reactionSeconds;
      return;
    }
    const path = this.nav.findPath(start.id, goal.id);
    if (!path) {
      this.waypoints = [];
      this.current = { ...this.current, velocity: { ...ZERO_VELOCITY } };
      this.setActivity(reacting ? "react" : "idle");
      if (reacting) this.reactRemaining = this.reactionSeconds;
      return;
    }
    this.follow(path, reacting);
  }

  private stroll(fromId: string, onward: boolean) {
    const { nav, random } = this.home;
    const exits = this.home.exits();
    const hops = STROLL_HOPS.min + Math.floor(random() * STROLL_HOPS.spread);
    const path = nav.stroll(fromId, hops, random, {
      heading: this.current.heading,
      end: (id) => exits.has(id) && random() < 0.8,
    });
    if (path.length < 2) return;
    const last = path[path.length - 1]!;
    // Someone who left the path returns to it first, rather than cutting the corner.
    this.follow(path, false, onward, true);
    if (exits.has(last)) this.exitNode = last;
  }

  private follow(path: readonly string[], reacting: boolean, throughStart = false, back = false) {
    this.pathsRequested += 1;
    const waypoints: WalkStep[] = [];
    const first = this.nav.nodePosition(path[0]!);
    const second = path[1] === undefined ? undefined : this.nav.nodePosition(path[1]);
    if (first && (throughStart || (back && this.offLink(first, second ?? first))))
      waypoints.push(first);
    for (let i = 1; i < path.length; i++) {
      const previousId = path[i - 1]!;
      const nodeId = path[i]!;
      const position = this.nav.nodePosition(nodeId);
      if (!position) continue;
      const edge = this.nav
        .neighbours(previousId)
        .find((link) => link.crossing && (link.from === nodeId || link.to === nodeId));
      const previous = edge && this.nav.nodePosition(previousId);
      waypoints.push(
        previous
          ? {
              ...position,
              crossing: {
                x: (previous.x + position.x) / 2,
                y: (previous.y + position.y) / 2,
                z: (previous.z + position.z) / 2,
              },
            }
          : position,
      );
    }
    const final = this.nav.nodePosition(path[path.length - 1]!)!;
    const last = waypoints[waypoints.length - 1];
    if (!last || Math.hypot(last.x - final.x, last.z - final.z) > EPSILON) {
      waypoints.push({ ...final });
    }
    this.waypoints = waypoints;
    if (reacting) {
      this.reactRemaining = this.reactionSeconds;
      this.setActivity("react");
    } else {
      this.reactRemaining = 0;
      this.setActivity(waypoints.length > 0 ? "walk" : "idle");
    }
    if (waypoints.length === 0) {
      this.current = { ...this.current, velocity: { ...ZERO_VELOCITY } };
    }
  }

  private offLink(a: Vec3, b: Vec3) {
    const { x, z } = this.current.position;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const span = dx * dx + dz * dz;
    const t = span > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / span)) : 0;
    return Math.hypot(x - a.x - dx * t, z - a.z - dz * t) > 1;
  }

  private setActivity(activity: PedestrianActivity): void {
    if (this.current.activity === activity) return;
    this.current = { ...this.current, activity };
  }
}

/**
 * Bounded crowd simulation over one local `NavData` graph. Population, reaction
 * radius and path work are all capped, so the system is safe to boot on a single
 * streamed chunk without loading a city graph.
 */
export function createPedestrianSystem(
  options: PedestrianSystemOptions = {},
): PedestrianSimulation {
  const nav = options.nav ?? createLocalNavGraph(options.navData ?? { nodes: [], links: [] });
  const maxPedestrians = Math.max(1, Math.floor(options.maxPedestrians ?? 128));
  const walkSpeed = Math.max(0.2, options.walkSpeedMps ?? 1.35);
  const runSpeed = Math.max(walkSpeed, options.runSpeedMps ?? 2.9);
  const reactionRadius = Math.max(0.5, options.reactionRadiusM ?? 9);
  const reactionSeconds = Math.max(0.1, options.reactionSeconds ?? 2.4);
  const hazardCooldownSeconds = Math.max(0, options.hazardCooldownSeconds ?? 1.2);
  const wanderIdleSeconds = Math.max(0.2, options.wanderIdleSeconds ?? 4.5);
  const spawnPrefix = options.spawnIdPrefix ?? "ped";
  const canCross = options.canCross ?? (() => true);
  const random = createSeededRandom(options.seed ?? 0x11_2026);
  const agentsById = new Map<string, LocalPedestrian>();
  let hazards: readonly Vec3[] = [];
  let obstacles: readonly PedestrianObstacle[] = [];
  let strangers: readonly Vec3[] = [];
  let exits: ReadonlyMap<string, PedestrianExit> = new Map();
  const space = Math.max(0, options.personalSpaceM ?? 0);
  const home: Home = {
    nav,
    random,
    canCross,
    obstacles: () => obstacles,
    exits: () => exits,
    others: agentsById,
    strangers: () => strangers,
    groundHeight: options.groundHeight,
    clear: options.clear,
    keepRight: Math.max(0, options.keepRightM ?? 0),
    space,
  };
  let reactions = 0;
  let updates = 0;
  let lastUpdateMs = 0;
  let totalUpdateMs = 0;

  const makeAgent = (spawn: PedestrianSpawn, wander: boolean): LocalPedestrian => {
    const agent = new LocalPedestrian(spawn, home, {
      wander,
      walkSpeed,
      runSpeed,
      reactionSeconds,
      wanderIdleSeconds,
      paceVariation: options.paceVariation ?? 0,
    });
    agentsById.set(agent.id, agent);
    return agent;
  };

  return {
    nav,
    maxPedestrians,
    get population() {
      return agentsById.size;
    },
    get bounds() {
      return nav.bounds;
    },
    agents: () => agentsById.values(),
    *figures() {
      for (const agent of agentsById.values()) yield { state: agent.figure };
    },
    setExits(next) {
      exits = next;
    },
    receive(person, nodeId) {
      if (!(person instanceof LocalPedestrian)) return false;
      if (agentsById.size >= maxPedestrians || agentsById.has(person.id)) return false;
      if (!nav.nodes.has(nodeId)) return false;
      agentsById.set(person.id, person);
      person.enter(home, nodeId);
      return true;
    },
    *crossers() {
      for (const agent of agentsById.values()) if (agent.isCrossing) yield agent;
    },
    spawn(spawn) {
      if (!spawn || typeof spawn.id !== "string" || spawn.id.length === 0) {
        throw new Error("Pedestrian needs a non-empty id");
      }
      if (agentsById.has(spawn.id)) throw new Error(`Pedestrian already exists: ${spawn.id}`);
      if (agentsById.size >= maxPedestrians) {
        throw new Error(`Pedestrian cap reached: ${maxPedestrians}`);
      }
      return makeAgent(spawn, true);
    },
    get: (id) => agentsById.get(id),
    despawn: (id) => agentsById.delete(id),
    spawnCrowd(count, crowdOptions = {}) {
      const wanted = Math.max(0, Math.floor(count));
      if (agentsById.size + wanted > maxPedestrians) {
        throw new Error(
          `Crowd of ${wanted} exceeds remaining cap ${maxPedestrians - agentsById.size}`,
        );
      }
      if (nav.nodeCount === 0) return [];
      const nodeIds = [...nav.nodes.keys()];
      // Deterministic Fisher-Yates over a copy, then walk from the start.
      for (let index = nodeIds.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(random() * (index + 1));
        const current = nodeIds[index];
        const other = nodeIds[swap];
        if (current !== undefined && other !== undefined) {
          nodeIds[index] = other;
          nodeIds[swap] = current;
        }
      }
      const created: Pedestrian[] = [];
      for (let index = 0; index < wanted; index += 1) {
        const nodeId = nodeIds[index % nodeIds.length];
        const position = nodeId ? nav.nodePosition(nodeId) : undefined;
        if (!position) continue;
        const id = `${spawnPrefix}-${String(index).padStart(3, "0")}`;
        if (agentsById.has(id)) continue;
        const spawn: PedestrianSpawn = {
          id,
          position: {
            x: position.x + (random() * 0.6 - 0.3),
            y: position.y,
            z: position.z + (random() * 0.6 - 0.3),
          },
          heading: random() * Math.PI * 2,
        };
        created.push(makeAgent(spawn, crowdOptions.wander ?? true));
      }
      return created;
    },
    spawnQueue(center, count, queueOptions = {}) {
      const wanted = Math.max(0, Math.floor(count));
      if (agentsById.size + wanted > maxPedestrians) {
        throw new Error(
          `Queue of ${wanted} exceeds remaining cap ${maxPedestrians - agentsById.size}`,
        );
      }
      const radius = Math.max(0, queueOptions.radius ?? 2.5);
      const prefix = queueOptions.idPrefix ?? `${spawnPrefix}-queue`;
      const created: Pedestrian[] = [];
      for (let index = 0; index < wanted; index += 1) {
        const id = `${prefix}-${String(index).padStart(2, "0")}`;
        if (agentsById.has(id)) continue;
        const angle = (index / Math.max(1, wanted)) * Math.PI * 2 + random() * 0.35;
        const distance = radius * Math.sqrt(random());
        const spawn: PedestrianSpawn = {
          id,
          position: {
            x: center.x + Math.cos(angle) * distance,
            y: center.y,
            z: center.z + Math.sin(angle) * distance,
          },
          heading: angle + Math.PI,
        };
        created.push(makeAgent(spawn, queueOptions.wander ?? false));
      }
      return created;
    },
    update(deltaSeconds) {
      const started = performance.now();
      const dt = Math.max(0, finite(deltaSeconds, 0));
      if (dt > 0) {
        for (const agent of agentsById.values()) {
          if (!hazards.length || !agent.canAutoReact()) continue;
          // The getter copies the full agent snapshot. Reuse it until the
          // first reaction, which ends this search.
          const { position } = agent.state;
          for (const hazard of hazards) {
            const dx = position.x - hazard.x,
              dz = position.z - hazard.z;
            if (
              dx * dx + dz * dz > reactionRadius * reactionRadius ||
              Math.abs(position.y - hazard.y) > 2
            )
              continue;
            agent.reactTo(hazard, hazardCooldownSeconds);
            reactions += 1;
            break;
          }
        }
        for (const agent of agentsById.values()) {
          agent.step(dt);
          const exit = agent.exit;
          if (!exit) continue;
          if (exit.to.receive(agent, exit.nodeId)) agentsById.delete(agent.id);
          else agent.stay();
        }
        updates += 1;
      }
      lastUpdateMs = performance.now() - started;
      totalUpdateMs += lastUpdateMs;
    },
    reactTo(position, radius = reactionRadius) {
      let changed = 0;
      const limit = Math.max(0, radius);
      for (const agent of agentsById.values()) {
        if (agent.isRiding) continue;
        const state = agent.state;
        if (Math.hypot(state.position.x - position.x, state.position.z - position.z) > limit) {
          continue;
        }
        agent.reactTo(position);
        changed += 1;
      }
      reactions += changed;
      return changed;
    },
    strike(id, from) {
      const hit = agentsById.get(id)?.strike(from) ?? false;
      if (hit) reactions += 1;
      return hit;
    },
    setHazards(positions) {
      hazards = positions.map((position) => ({ x: position.x, y: position.y, z: position.z }));
    },
    setObstacles(list) {
      // Only cars near this crowd's graph matter; keep the per-agent scan short.
      const { minX, maxX, minZ, maxZ } = nav.bounds;
      obstacles = list.filter(
        ({ position: p, halfLength }) =>
          p.x > minX - halfLength - 2 &&
          p.x < maxX + halfLength + 2 &&
          p.z > minZ - halfLength - 2 &&
          p.z < maxZ + halfLength + 2,
      );
    },
    setStrangers(positions) {
      const { minX, maxX, minZ, maxZ } = nav.bounds;
      strangers = positions.filter(
        ({ x, z }) => x > minX - 4 && x < maxX + 4 && z > minZ - 4 && z < maxZ + 4,
      );
    },
    setRiding(id, riding, position) {
      const agent = agentsById.get(id);
      if (!agent) return false;
      if (riding) {
        if (agent.isRiding) return false;
        agent.beginRide(position);
      } else {
        if (!agent.isRiding) return false;
        agent.endRide(position);
      }
      return true;
    },
    metrics() {
      let walking = 0;
      let idle = 0;
      let reacting = 0;
      let riding = 0;
      let pathRequests = 0;
      for (const agent of agentsById.values()) {
        const state = agent.state;
        if (state.activity === "ride") riding += 1;
        else if (state.activity === "react") reacting += 1;
        else if (state.activity === "idle") idle += 1;
        else walking += 1;
        pathRequests += agent.pathRequestCount;
      }
      return {
        population: agentsById.size,
        walking,
        idle,
        reacting,
        riding,
        pathsRequested: pathRequests,
        reactions,
        updates,
        lastUpdateMs,
        totalUpdateMs,
      };
    },
    clear() {
      agentsById.clear();
      hazards = [];
      obstacles = [];
      strangers = [];
      reactions = 0;
      updates = 0;
      lastUpdateMs = 0;
      totalUpdateMs = 0;
    },
  };
}
