import type {
  NavData,
  Pedestrian,
  PedestrianActivity,
  PedestrianSpawn,
  PedestrianState,
  PedestrianSystem,
  Vec3,
} from "../../contracts";
import { createLocalNavGraph, type LocalNavGraph } from "./nav";
import { createSeededRandom } from "./random";

export interface PedestrianSystemOptions {
  /** Injected local walk graph. The lead supplies one chunk's `navData`, not the city. */
  readonly navData?: NavData;
  /** Pre-built graph, takes precedence over `navData`. */
  readonly nav?: LocalNavGraph;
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
  /** Advances every agent and the hazard reaction check in one call. */
  update(deltaSeconds: number): void;
  /** Startles every agent inside the radius; returns how many reacted. */
  reactTo(position: Vec3, radius?: number): number;
  /** Cars, trams or other moving hazards near the crowd. */
  setHazards(positions: readonly Vec3[]): void;
  /**
   * Knocks down the nearest agent within `reach` in front of `from` (inside a
   * 100° cone around `direction`). Returns its id, or undefined if none was hit.
   */
  strike(
    from: Vec3,
    direction: { readonly x: number; readonly z: number },
    reach?: number,
  ): string | undefined;
  /** Knocks a specific agent down, falling away from `source`. */
  knockDown(id: string, source: Vec3, seconds?: number): boolean;
  setRiding(id: string, riding: boolean, position?: Vec3): boolean;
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

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

class LocalPedestrian implements Pedestrian {
  readonly id: string;
  private current: PedestrianState;
  private waypoints: Vec3[] = [];
  private reactRemaining = 0;
  private idleRemaining = 0;
  private riding = false;
  private hazardCooldown = 0;
  private downRemaining = 0;
  private downTotal = 0;
  private downSource: Vec3 | undefined;
  private fallSign = 1;
  private readonly wander: boolean;
  private readonly nav: LocalNavGraph;
  private readonly random: () => number;
  private readonly walkSpeed: number;
  private readonly runSpeed: number;
  private readonly reactionSeconds: number;
  private readonly wanderIdleSeconds: number;
  private pathsRequested = 0;

  constructor(
    spawn: PedestrianSpawn,
    nav: LocalNavGraph,
    random: () => number,
    options: {
      readonly wander: boolean;
      readonly walkSpeed: number;
      readonly runSpeed: number;
      readonly reactionSeconds: number;
      readonly wanderIdleSeconds: number;
    },
  ) {
    this.id = spawn.id;
    this.nav = nav;
    this.random = random;
    this.wander = options.wander;
    this.walkSpeed = options.walkSpeed;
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
    this.idleRemaining = random() * options.wanderIdleSeconds;
  }

  get state(): PedestrianState {
    return {
      ...this.current,
      velocity: { ...this.current.velocity },
      position: { ...this.current.position },
    };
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

  canAutoReact(): boolean {
    return !this.riding && this.hazardCooldown <= 0 && this.reactRemaining <= 0 && !this.isDown;
  }

  get isDown(): boolean {
    return this.downRemaining > 0;
  }

  /** 0 standing, 1 lying flat; eases down over 0.35 s and back up over the last 0.6 s. */
  get downAmount(): number {
    if (this.downRemaining <= 0) return 0;
    const fallen = this.downTotal - this.downRemaining;
    const falling = Math.min(1, fallen / 0.35);
    const rising = Math.min(1, this.downRemaining / 0.6);
    const eased = Math.min(falling * falling, rising);
    return Math.max(0, Math.min(1, eased));
  }

  /** +1 falls backwards, −1 forwards. */
  get fallDirection(): number {
    return this.fallSign;
  }

  knockDown(source: Vec3, seconds: number): void {
    if (this.riding) return;
    const dx = this.current.position.x - source.x;
    const dz = this.current.position.z - source.z;
    const facingX = -Math.sin(this.current.heading);
    const facingZ = -Math.cos(this.current.heading);
    // Pushed along +away; falling backwards means the head moves against facing.
    this.fallSign = dx * facingX + dz * facingZ > 0 ? -1 : 1;
    this.downTotal = Math.max(0.8, seconds);
    this.downRemaining = this.downTotal;
    this.downSource = { x: source.x, y: source.y, z: source.z };
    this.waypoints = [];
    this.reactRemaining = 0;
    this.current = { ...this.current, activity: "idle", velocity: { ...ZERO_VELOCITY } };
  }

  setDestination(destination: Vec3 | null): void {
    if (this.riding) return;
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
    if (this.riding || this.isDown) return;
    const dx = this.current.position.x - position.x;
    const dz = this.current.position.z - position.z;
    const distance = Math.hypot(dx, dz);
    const awayX = distance > EPSILON ? dx / distance : Math.sin(this.current.heading);
    const awayZ = distance > EPSILON ? dz / distance : Math.cos(this.current.heading);
    const fleeDistance = 14 + this.random() * 8;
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

  step(deltaSeconds: number): void {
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
    if (this.downRemaining > 0) {
      this.downRemaining = Math.max(0, this.downRemaining - dt);
      if (this.downRemaining > 0) return;
      const source = this.downSource;
      this.downSource = undefined;
      if (source) this.reactTo(source, 3);
      return;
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
      this.idleRemaining = this.wanderIdleSeconds * (0.6 + this.random() * 0.8);
      const nearest = this.nav.nearest(this.current.position);
      if (!nearest) return;
      const nextId = this.nav.randomWalkNode(nearest.id, this.random);
      const next = this.nav.nodePosition(nextId);
      if (next) this.routeTo(next, false);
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
            y: this.current.position.y,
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
      this.idleRemaining = this.wanderIdleSeconds * (0.4 + this.random() * 0.8);
    } else if (this.current.activity !== "react" && (lastDx !== 0 || lastDz !== 0)) {
      if (this.current.activity !== "walk") this.setActivity("walk");
    }
  }

  beginRide(): void {
    this.riding = true;
    this.waypoints = [];
    this.reactRemaining = 0;
    this.current = {
      ...this.current,
      activity: "ride",
      velocity: { ...ZERO_VELOCITY },
    };
  }

  endRide(position?: Vec3): void {
    this.riding = false;
    this.waypoints = [];
    this.reactRemaining = 0;
    this.idleRemaining = this.wanderIdleSeconds * (0.4 + this.random() * 0.8);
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
      this.setActivity(reacting ? "react" : "idle");
      if (reacting) this.reactRemaining = this.reactionSeconds;
      return;
    }
    const path = this.nav.findPath(start.id, goal.id);
    if (!path) {
      this.waypoints = [];
      this.setActivity(reacting ? "react" : "idle");
      if (reacting) this.reactRemaining = this.reactionSeconds;
      return;
    }
    this.pathsRequested += 1;
    const waypoints: Vec3[] = [];
    for (const nodeId of path.slice(1)) {
      const position = this.nav.nodePosition(nodeId);
      if (position) waypoints.push({ ...position });
    }
    const final = goal.position;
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
  const random = createSeededRandom(options.seed ?? 0x11_2026);
  const agentsById = new Map<string, LocalPedestrian>();
  let hazards: readonly Vec3[] = [];
  let reactions = 0;
  let updates = 0;
  let lastUpdateMs = 0;
  let totalUpdateMs = 0;

  const makeAgent = (spawn: PedestrianSpawn, wander: boolean): LocalPedestrian => {
    const agent = new LocalPedestrian(spawn, nav, random, {
      wander,
      walkSpeed,
      runSpeed,
      reactionSeconds,
      wanderIdleSeconds,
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
          if (!agent.canAutoReact()) continue;
          for (const hazard of hazards) {
            const state = agent.state;
            const distance = Math.hypot(state.position.x - hazard.x, state.position.z - hazard.z);
            if (distance > reactionRadius) continue;
            agent.reactTo(hazard, hazardCooldownSeconds);
            reactions += 1;
            break;
          }
        }
        for (const agent of agentsById.values()) agent.step(dt);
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
    setHazards(positions) {
      hazards = positions.map((position) => ({ x: position.x, y: position.y, z: position.z }));
    },
    strike(from, direction, reach = 1.4) {
      const length = Math.hypot(direction.x, direction.z);
      if (length < EPSILON) return undefined;
      const dirX = direction.x / length;
      const dirZ = direction.z / length;
      let best: LocalPedestrian | undefined;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const agent of agentsById.values()) {
        if (agent.isRiding || agent.isDown) continue;
        const { position } = agent.state;
        const dx = position.x - from.x;
        const dz = position.z - from.z;
        const distance = Math.hypot(dx, dz);
        if (distance > reach || Math.abs(position.y - from.y) > 1.6) continue;
        if (distance > 0.25 && (dx * dirX + dz * dirZ) / distance < Math.cos((50 * Math.PI) / 180))
          continue;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = agent;
        }
      }
      if (!best) return undefined;
      best.knockDown(from, 2.6);
      return best.id;
    },
    knockDown(id, source, seconds = 2.6) {
      const agent = agentsById.get(id);
      if (!agent || agent.isRiding) return false;
      agent.knockDown(source, seconds);
      return true;
    },
    setRiding(id, riding, position) {
      const agent = agentsById.get(id);
      if (!agent) return false;
      if (riding) {
        if (agent.isRiding) return false;
        agent.beginRide();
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
      reactions = 0;
      updates = 0;
      lastUpdateMs = 0;
      totalUpdateMs = 0;
    },
  };
}
