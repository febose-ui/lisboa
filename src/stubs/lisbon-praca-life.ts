import type { PedestrianActivity, PedestrianState, Vec2, Vec3 } from "../contracts";

/**
 * Life on the open Praça do Comércio: people strolling, talking in small
 * groups, sitting on the benches and photographing the arch and the statue.
 *
 * The streamed crowd walks the mapped footway network, which barely enters the
 * open square, so the square read as empty. This simulation owns the open
 * paving instead. It is pure logic (seeded, no Three.js): agents are drawn by
 * the shared pedestrian batch, which reads `pose` for sitting and gestures.
 */

export interface PracaPose {
  /** 0 standing … 1 seated. */
  readonly sit: number;
  /** Conversational arm gesture, 0 … 1. */
  readonly talk: number;
  /** Both hands raised holding a phone or camera, 0 … 1. */
  readonly photo: number;
}

export interface PracaPerson {
  readonly state: PedestrianState;
  readonly pose: PracaPose;
  readonly role: PracaRole;
}

export type PracaRole = "stroll" | "group" | "sit" | "photo";

export interface PracaSeat {
  readonly x: number;
  readonly z: number;
  /** Heading the seated person faces (game convention, 0 faces −Z). */
  readonly heading: number;
}

export interface PracaArea {
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Open paving a person may stand on: inside the square, off roads and props. */
  walkable(point: Vec2): boolean;
}

/** A moving or parked vehicle people must keep clear of. */
export interface PracaHazard {
  readonly position: Vec3;
  readonly heading: number;
  readonly speed: number;
  readonly halfLength: number;
  readonly halfWidth: number;
}

export interface PracaLifeOptions {
  readonly area: PracaArea;
  readonly height: (x: number, z: number) => number;
  readonly seats?: readonly PracaSeat[];
  /** Points people photograph (the arch, the statue). */
  readonly sights?: readonly Vec2[];
  readonly seed?: number;
  /** Grid spacing for the walkable cells. */
  readonly cell?: number;
  readonly capacity?: number;
  /** Places people gather (the arch front, the statue ring, the riverfront). */
  readonly hotspots?: readonly {
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
}

/** People on the open square by hour: quiet at night, busiest mid-afternoon. */
export function pracaCrowdTarget(hour: number): number {
  const table: readonly (readonly [number, number])[] = [
    [0, 9],
    [5, 5],
    [7, 18],
    [9, 58],
    [11, 92],
    [13, 107],
    [15, 116],
    [17, 112],
    [19, 97],
    [21, 73],
    [23, 30],
    [24, 9],
  ];
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < table.length; i++) {
    const [h1, v1] = table[i]!;
    const [h0, v0] = table[i - 1]!;
    if (h <= h1) return Math.round(v0 + ((v1 - v0) * (h - h0)) / (h1 - h0));
  }
  return 5;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Agent {
  readonly id: string;
  role: PracaRole;
  x: number;
  z: number;
  y: number;
  heading: number;
  speed: number;
  vx: number;
  vz: number;
  activity: PedestrianActivity;
  target?: Vec2;
  wait: number;
  life: number;
  sit: number;
  talk: number;
  photo: number;
  group?: Group;
  seat?: number;
  sight?: Vec2;
  shots: number;
  avoid: number;
  /** Sidestep round other people, metres per second. */
  sideX: number;
  sideZ: number;
  stumble: number;
  leaving: boolean;
}

interface Group {
  readonly x: number;
  readonly z: number;
  members: Agent[];
  speaker: number;
  turn: number;
  life: number;
}

/** Shoulder room between two people, and how far ahead they start to make it. */
const ROOM_M = 0.65;
/** The same for the player, who does not step aside in return, and the least they put up with. */
const STRANGER_ROOM_M = 0.9;
const STRANGER_REACH_M = 0.5;
const SIGHT_M = 3.2;
const SIDESTEP_MPS = 1.1;
const TAU = Math.PI * 2;
const headingTowards = (dx: number, dz: number) => Math.atan2(-dx, -dz);

function wrapAngle(a: number) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function createPracaLife(options: PracaLifeOptions) {
  const random = mulberry(options.seed ?? 0x9a7a);
  const capacity = options.capacity ?? 150;
  const spacing = options.cell ?? 2;
  const seats = options.seats ?? [];
  const sights = options.sights ?? [];
  const agents: Agent[] = [];
  const groups = new Set<Group>();
  const seated = new Map<number, Agent>();
  let cells: Vec2[] = [];
  let edgeCells: Vec2[] = [];
  let hotCells: Vec2[] = [];
  let cellSet = new Set<string>();
  let serial = 0;
  let spawnTimer = 0;
  let lookTimer = 0;
  let strangers: readonly Vec3[] = [];

  const key = (x: number, z: number) => `${Math.round(x / spacing)},${Math.round(z / spacing)}`;
  function rebuild() {
    const { minX, maxX, minZ, maxZ } = options.area.bounds;
    cells = [];
    cellSet = new Set();
    for (let x = minX + spacing / 2; x < maxX; x += spacing) {
      for (let z = minZ + spacing / 2; z < maxZ; z += spacing) {
        const point = { x, z };
        if (!options.area.walkable(point)) continue;
        cells.push(point);
        cellSet.add(key(x, z));
      }
    }
    edgeCells = cells.filter(
      ({ x, z }) =>
        !cellSet.has(key(x + spacing * 3, z)) ||
        !cellSet.has(key(x - spacing * 3, z)) ||
        !cellSet.has(key(x, z + spacing * 3)) ||
        !cellSet.has(key(x, z - spacing * 3)),
    );
    const hotspots = options.hotspots ?? [];
    hotCells = cells.filter(({ x, z }) =>
      hotspots.some((spot) => Math.hypot(x - spot.x, z - spot.z) < spot.radius),
    );
  }
  rebuild();

  /** Walkable at grid resolution (cheap) — the open square, not roads or props. */
  const open = (x: number, z: number) => cellSet.has(key(x, z));

  function clearLine(a: Vec2, b: Vec2) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / spacing);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!open(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
    }
    return true;
  }

  function pickTarget(from: Vec2, minDistance = 14, pool = cells): Vec2 | undefined {
    for (let attempt = 0; attempt < 24; attempt++) {
      const cell = pool[Math.floor(random() * pool.length)];
      if (!cell) return undefined;
      const jitter = {
        x: cell.x + (random() - 0.5) * spacing,
        z: cell.z + (random() - 0.5) * spacing,
      };
      if (Math.hypot(jitter.x - from.x, jitter.z - from.z) < minDistance) continue;
      if (clearLine(from, jitter)) return jitter;
    }
    return undefined;
  }

  function nearestCell(from: Vec2): Vec2 | undefined {
    let best: Vec2 | undefined;
    let bestDistance = Infinity;
    for (const cell of cells) {
      const d = (cell.x - from.x) ** 2 + (cell.z - from.z) ** 2;
      if (d < bestDistance) {
        bestDistance = d;
        best = cell;
      }
    }
    return best;
  }

  function makeAgent(role: PracaRole, at: Vec2): Agent {
    const agent: Agent = {
      id: `praca-${serial++}`,
      role,
      x: at.x,
      z: at.z,
      y: options.height(at.x, at.z),
      heading: random() * TAU - Math.PI,
      speed: 1.0 + random() * 0.45,
      vx: 0,
      vz: 0,
      activity: "idle",
      wait: random() * 4,
      life: 60 + random() * 160,
      sit: 0,
      talk: 0,
      photo: 0,
      shots: 0,
      avoid: 0,
      sideX: 0,
      sideZ: 0,
      stumble: 0,
      leaving: false,
    };
    agents.push(agent);
    return agent;
  }

  function becomeStroller(agent: Agent) {
    if (agent.group) {
      agent.group.members = agent.group.members.filter((member) => member !== agent);
      if (agent.group.members.length < 2) {
        for (const member of agent.group.members) member.group = undefined;
        for (const member of agent.group.members) member.role = "stroll";
        groups.delete(agent.group);
      }
    }
    if (agent.seat !== undefined) seated.delete(agent.seat);
    agent.group = undefined;
    agent.seat = undefined;
    agent.sight = undefined;
    agent.role = "stroll";
    agent.target = undefined;
    agent.wait = random() * 2;
  }

  function formGroup(at: Vec2, size: number, members?: Agent[]) {
    const group: Group = {
      x: at.x,
      z: at.z,
      members: [],
      speaker: 0,
      turn: 3,
      life: 40 + random() * 90,
    };
    const radius = 0.62 + size * 0.07;
    const start = random() * TAU;
    for (let i = 0; i < size; i++) {
      const angle = start + (i / size) * TAU + (random() - 0.5) * 0.4;
      const spot = { x: at.x + Math.sin(angle) * radius, z: at.z + Math.cos(angle) * radius };
      const agent = members?.[i] ?? makeAgent("group", spot);
      agent.role = "group";
      agent.group = group;
      agent.target = spot;
      group.members.push(agent);
    }
    groups.add(group);
  }

  function spawn(atEdge: boolean) {
    const pool =
      atEdge && edgeCells.length ? edgeCells : hotCells.length && random() < 0.7 ? hotCells : cells;
    const at = pool[Math.floor(random() * pool.length)];
    if (!at) return;
    const roll = random();
    const freeSeats = seats.map((_, i) => i).filter((i) => !seated.has(i));
    if (roll < 0.2 && freeSeats.length && !atEdge) {
      const index = freeSeats[Math.floor(random() * freeSeats.length)]!;
      const seat = seats[index]!;
      const agent = makeAgent("sit", seat);
      agent.seat = index;
      agent.heading = seat.heading;
      agent.sit = 1;
      seated.set(index, agent);
      return;
    }
    if (roll < 0.46 && !atEdge) {
      const size = 2 + Math.floor(random() * 3);
      if (agents.length + size <= capacity) formGroup(at, size);
      return;
    }
    if (roll < 0.6 && sights.length) {
      const agent = makeAgent("photo", at);
      agent.sight = sights[Math.floor(random() * sights.length)];
      return;
    }
    makeAgent("stroll", at);
  }

  function inBox(agent: Agent, hazard: PracaHazard, ahead: number, margin: number) {
    const fx = -Math.sin(hazard.heading);
    const fz = -Math.cos(hazard.heading);
    const dx = agent.x - hazard.position.x;
    const dz = agent.z - hazard.position.z;
    const along = dx * fx + dz * fz;
    const across = dx * -fz + dz * fx;
    const inside =
      along > -hazard.halfLength - margin &&
      along < hazard.halfLength + margin + ahead &&
      Math.abs(across) < hazard.halfWidth + margin;
    return { inside, along, across, fx, fz };
  }

  /** Keeps every agent outside every vehicle and steps them out of the path of moving ones. */
  function avoid(agent: Agent, hazards: readonly PracaHazard[]) {
    for (const hazard of hazards) {
      if (Math.abs(hazard.position.y - agent.y) > 2.5) continue;
      const solid = inBox(agent, hazard, 0, 0.45);
      if (solid.inside) {
        // Hard rule: nobody stands inside or touching a vehicle. Step to the nearer side.
        const side = solid.across >= 0 ? 1 : -1;
        const push = hazard.halfWidth + 0.5 - Math.abs(solid.across);
        agent.x += -solid.fz * side * push;
        agent.z += solid.fx * side * push;
      }
      if (hazard.speed < 1) continue;
      const lookAhead = hazard.speed * 1.4 + 1.5;
      const path = inBox(agent, hazard, lookAhead, 1.1);
      if (!path.inside || path.along < -hazard.halfLength) continue;
      const side = path.across >= 0 ? 1 : -1;
      const run = 2.6 + Math.min(1.6, hazard.speed * 0.08);
      agent.vx = -path.fz * side * run - path.fx * 0.4;
      agent.vz = path.fx * side * run - path.fz * 0.4;
      agent.avoid = 0.7;
      agent.activity = "run";
      agent.heading = headingTowards(agent.vx, agent.vz);
      if (agent.role === "sit" || agent.role === "group") becomeStroller(agent);
    }
  }

  function walkTowards(agent: Agent, target: Vec2, dt: number, speed: number) {
    const dx = target.x - agent.x;
    const dz = target.z - agent.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.05) {
      agent.vx = 0;
      agent.vz = 0;
      return true;
    }
    const step = Math.min(distance, speed * dt);
    agent.vx = (dx / distance) * speed;
    agent.vz = (dz / distance) * speed;
    agent.x += (dx / distance) * step;
    agent.z += (dz / distance) * step;
    const desired = headingTowards(dx, dz);
    agent.heading += wrapAngle(desired - agent.heading) * Math.min(1, dt * 8);
    return step >= distance;
  }

  type Body = Pick<Agent, "id" | "x" | "z" | "vx" | "vz">;

  /** People on the move step round whoever they would otherwise brush against. */
  function lookAround(agent: Agent) {
    agent.sideX = agent.sideZ = 0;
    if (agent.activity !== "walk" && agent.activity !== "run") return;
    let pushX = 0;
    let pushZ = 0;
    const meet = (other: Body, room: number) => {
      const dx = other.x - agent.x;
      const dz = other.z - agent.z;
      if (dx * dx + dz * dz > SIGHT_M * SIGHT_M || other === agent) return;
      const vx = other.vx - agent.vx;
      const vz = other.vz - agent.vz;
      const closing = vx * vx + vz * vz;
      const wait = closing > 0.01 ? Math.max(0, -(dx * vx + dz * vz) / closing) : 0;
      if (wait > 1.6) return;
      const missX = dx + vx * wait;
      const missZ = dz + vz * wait;
      const miss = Math.hypot(missX, missZ);
      if (miss >= room) return;
      const weight = 1 - miss / room + 0.4;
      if (miss > 0.03) {
        pushX -= (missX / miss) * weight;
        pushZ -= (missZ / miss) * weight;
      } else {
        // Head on, everyone passes on the right; side by side they part.
        const side = agent.vx * other.vx + agent.vz * other.vz < 0 || agent.id < other.id ? 1 : -1;
        pushX += Math.cos(agent.heading) * side * weight;
        pushZ -= Math.sin(agent.heading) * side * weight;
      }
    };
    for (const other of agents) meet(other, ROOM_M);
    for (const { x, y, z } of strangers)
      if (Math.abs(y - agent.y) < 1.5) meet({ id: "", x, z, vx: 0, vz: 0 }, STRANGER_ROOM_M);
    const push = Math.hypot(pushX, pushZ);
    if (push < 1e-3) return;
    const pace = (Math.min(1, push) * SIDESTEP_MPS) / push;
    agent.sideX = pushX * pace;
    agent.sideZ = pushZ * pace;
  }

  function giveRoom(dt: number) {
    lookTimer -= dt;
    if (lookTimer <= 0) {
      lookTimer = 0.1;
      for (const agent of agents) lookAround(agent);
    }
    for (const agent of agents) {
      if (!agent.sideX && !agent.sideZ) continue;
      const x = agent.x + agent.sideX * dt;
      const z = agent.z + agent.sideZ * dt;
      // A stride of open paving has to be left beyond the step.
      if (!open(x, z) || !open(x + Math.sign(agent.sideX), z + Math.sign(agent.sideZ))) continue;
      agent.x = x;
      agent.z = z;
    }
    // Someone who walks right into them pushes them back a little.
    for (const stranger of strangers)
      for (const agent of agents) {
        if (agent.role === "sit" || Math.abs(stranger.y - agent.y) > 1.5) continue;
        const dx = agent.x - stranger.x;
        const dz = agent.z - stranger.z;
        const distance = Math.hypot(dx, dz);
        if (distance >= STRANGER_REACH_M || distance < 1e-6) continue;
        const x = stranger.x + (dx / distance) * STRANGER_REACH_M;
        const z = stranger.z + (dz / distance) * STRANGER_REACH_M;
        if (open(x, z)) [agent.x, agent.z] = [x, z];
      }
  }

  function face(agent: Agent, heading: number, dt: number) {
    agent.heading += wrapAngle(heading - agent.heading) * Math.min(1, dt * 4);
  }

  function updateAgent(agent: Agent, dt: number) {
    agent.life -= dt;
    if (agent.stumble > 0) {
      agent.stumble -= dt;
      agent.activity = "stumble";
      agent.vx = agent.vz = 0;
      if (agent.stumble <= 0) agent.avoid = 0.6;
      return;
    }
    if (agent.avoid > 0) {
      agent.avoid -= dt;
      const nx = agent.x + agent.vx * dt;
      const nz = agent.z + agent.vz * dt;
      agent.x = nx;
      agent.z = nz;
      agent.activity = "run";
      agent.sit = Math.max(0, agent.sit - dt * 4);
      agent.talk = agent.photo = 0;
      if (agent.avoid <= 0) {
        agent.target = undefined;
        agent.wait = 0.8 + random();
      }
      return;
    }
    const ease = (value: number, goal: number, rate = 3) =>
      value + (goal - value) * Math.min(1, dt * rate);
    switch (agent.role) {
      case "sit": {
        const seat = agent.seat === undefined ? undefined : seats[agent.seat];
        if (!seat || agent.life <= 0) {
          becomeStroller(agent);
          break;
        }
        agent.x = seat.x;
        agent.z = seat.z;
        face(agent, seat.heading, dt);
        agent.sit = ease(agent.sit, 1);
        agent.talk = ease(agent.talk, Math.sin(agent.life * 0.3) > 0.6 ? 0.5 : 0);
        agent.activity = "idle";
        agent.vx = agent.vz = 0;
        break;
      }
      case "group": {
        const group = agent.group;
        if (!group || group.life <= 0) {
          becomeStroller(agent);
          break;
        }
        const arrived = agent.target ? walkTowards(agent, agent.target, dt, agent.speed) : true;
        if (arrived) {
          agent.activity = "idle";
          face(agent, headingTowards(group.x - agent.x, group.z - agent.z), dt);
          const index = group.members.indexOf(agent);
          const speaking = index === group.speaker;
          agent.talk = ease(agent.talk, speaking ? 1 : 0.18, 2);
        } else agent.activity = "walk";
        break;
      }
      case "photo": {
        const sight = agent.sight;
        if (!sight || agent.shots > 2) {
          becomeStroller(agent);
          break;
        }
        if (agent.target) {
          agent.activity = "walk";
          agent.photo = ease(agent.photo, 0, 6);
          if (walkTowards(agent, agent.target, dt, agent.speed)) {
            agent.target = undefined;
            agent.wait = 3 + random() * 4;
          }
          break;
        }
        agent.activity = "idle";
        face(agent, headingTowards(sight.x - agent.x, sight.z - agent.z), dt);
        agent.wait -= dt;
        agent.photo = ease(agent.photo, agent.wait > 1 ? 1 : 0, 4);
        if (agent.wait <= 0) {
          agent.shots++;
          agent.target = pickTarget(agent, 4);
        }
        break;
      }
      default: {
        agent.photo = ease(agent.photo, 0, 6);
        agent.talk = ease(agent.talk, 0, 4);
        agent.sit = ease(agent.sit, 0, 4);
        if (agent.target) {
          agent.activity = "walk";
          if (walkTowards(agent, agent.target, dt, agent.speed)) {
            agent.target = undefined;
            agent.wait = agent.leaving ? 0 : 1.5 + random() * 7;
          }
          break;
        }
        agent.activity = "idle";
        agent.vx = agent.vz = 0;
        if (!open(agent.x, agent.z)) {
          // Back onto the open paving after dodging a car onto a road or kerb.
          agent.target = nearestCell(agent);
          break;
        }
        agent.wait -= dt;
        if (agent.wait > 0) break;
        if (agent.life <= 0 && !agent.leaving) {
          agent.leaving = true;
          agent.target = pickTarget(agent, 6, edgeCells);
          break;
        }
        agent.target = pickTarget(agent, 14, hotCells.length && random() < 0.5 ? hotCells : cells);
        agent.wait = 2;
      }
    }
  }

  return {
    get population() {
      return agents.length;
    },
    get cellCount() {
      return cells.length;
    },
    /** Recompute the walkable grid after the tiles under the square changed. */
    rebuild,
    *agents(): Iterable<PracaPerson> {
      for (const agent of agents) {
        yield {
          role: agent.role,
          pose: { sit: agent.sit, talk: agent.talk, photo: agent.photo },
          state: {
            id: agent.id,
            position: { x: agent.x, y: agent.y + (agent.sit > 0.5 ? 0.02 : 0), z: agent.z },
            heading: agent.heading,
            activity: agent.activity,
            velocity: { x: agent.vx, y: 0, z: agent.vz },
          },
        };
      }
    },
    /** `people` are those outside the square's own crowd, such as the player on foot. */
    update(
      dt: number,
      hour: number,
      hazards: readonly PracaHazard[] = [],
      scale = 1,
      people: readonly Vec3[] = [],
    ) {
      strangers = people;
      const step = Math.max(0, Math.min(0.1, dt));
      if (!cells.length) return;
      const target = Math.min(capacity, Math.round(pracaCrowdTarget(hour) * scale));
      if (agents.length === 0) {
        // A new game starts on a lived-in square, not an empty one filling up.
        let guard = 0;
        while (agents.length < target && guard++ < target * 3) spawn(false);
      }
      spawnTimer -= step;
      if (spawnTimer <= 0) {
        // Catch up quickly when the hour (or a new game) leaves the square far below target.
        spawnTimer = agents.length < target * 0.7 ? 0.35 : 1.6;
        if (agents.length < target) spawn(true);
        else if (agents.length > target + 3) {
          const stroller = agents.find((agent) => agent.role === "stroll" && !agent.leaving);
          if (stroller) stroller.life = 0;
        }
        // Strollers join up into conversations now and then.
        const loose = agents.filter(
          (agent) => agent.role === "stroll" && !agent.target && !agent.leaving,
        );
        if (loose.length >= 2 && groups.size < Math.ceil(target / 9) && random() < 0.35) {
          const [a, b] = loose;
          formGroup({ x: (a!.x + b!.x) / 2, z: (a!.z + b!.z) / 2 }, 2, [a!, b!]);
        }
      }
      for (const group of groups) {
        group.life -= step;
        group.turn -= step;
        if (group.turn <= 0) {
          group.turn = 2.5 + random() * 4;
          group.speaker = Math.floor(random() * group.members.length);
        }
      }
      for (const agent of agents) {
        avoid(agent, hazards);
        updateAgent(agent, step);
      }
      giveRoom(step);
      for (const agent of agents) agent.y = options.height(agent.x, agent.z);
      for (let i = agents.length - 1; i >= 0; i--) {
        const agent = agents[i]!;
        if (agent.leaving && !agent.target && agent.activity === "idle") {
          if (agent.seat !== undefined) seated.delete(agent.seat);
          agents.splice(i, 1);
        }
      }
    },
    /** A car hit: the person staggers, then hurries away. */
    strike(id: string, from: Vec3) {
      const agent = agents.find((candidate) => candidate.id === id);
      if (!agent || agent.stumble > 0) return false;
      becomeStroller(agent);
      agent.stumble = 0.4;
      agent.heading = headingTowards(from.x - agent.x, from.z - agent.z);
      const dx = agent.x - from.x;
      const dz = agent.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      agent.vx = (dx / d) * 3.4;
      agent.vz = (dz / d) * 3.4;
      return true;
    },
    /** Startles everyone within `radius` (a punch, a crash, gunfire). */
    reactTo(position: Vec3, radius = 8) {
      let count = 0;
      for (const agent of agents) {
        const dx = agent.x - position.x;
        const dz = agent.z - position.z;
        const d = Math.hypot(dx, dz);
        if (d > radius || agent.stumble > 0) continue;
        becomeStroller(agent);
        agent.vx = (dx / (d || 1)) * 3.2;
        agent.vz = (dz / (d || 1)) * 3.2;
        agent.avoid = 1.6;
        agent.heading = headingTowards(agent.vx, agent.vz);
        count++;
      }
      return count;
    },
    clear() {
      agents.length = 0;
      groups.clear();
      seated.clear();
    },
  };
}

export type PracaLife = ReturnType<typeof createPracaLife>;
