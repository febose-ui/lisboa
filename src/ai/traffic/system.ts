import type {
  RoadEdge,
  RoadGraph,
  RoadNode,
  Vec2,
  Vec3,
  Vehicle,
  VehicleType,
} from "../../contracts";
import { planRoute } from "../../ui/route";
import {
  createLanePath,
  laneCountFor,
  laneKey,
  projectOnLane,
  sampleLane,
  type LanePath,
} from "./lane";
import {
  TRAFFIC_TYPE_MIX,
  TRAFFIC_HALF_WIDTH_M,
  cruiseSpeedMps,
  densityForTimeOfDay,
  followingSpeedMps,
  isDrivableRoad,
  stopSpeedMps,
  vehicleProfile,
  weatherSpeedFactor,
  wrapAngle,
} from "./model";
import {
  approachAspect,
  buildSignalPlan,
  isRoundaboutNode,
  junctionAt,
  signalAspect,
  type SignalPlan,
} from "./signals";
import { assessTrafficHazards, hazardReach, sweepContact, type HazardSweep } from "./reactions";
import { createThroughRoutes } from "./through-routes";
import {
  DEFAULT_TRAFFIC_CONFIG,
  type TrafficConfig,
  type PoliceOrder,
  type TrafficDirection,
  type TrafficObstacle,
  type TrafficReaction,
  type TrafficSpawnRequest,
  type TrafficState,
  type TrafficSystem,
  type TrafficSystemOptions,
  type TrafficUpdateReport,
  type TrafficVehicleSnapshot,
  type TrafficWaitReason,
} from "./types";

/** A street the car has already decided to turn into. */
interface NextLane {
  readonly edge: RoadEdge;
  readonly direction: TrafficDirection;
  readonly lane: number;
  readonly path: LanePath;
}

/** Lane pose `ahead` metres along the car's route, straight on past its end. */
function routeAhead(
  member: { path: LanePath; distanceM: number; route: NextLane[] },
  ahead: number,
) {
  let path = member.path;
  let distanceM = member.distanceM + ahead;
  for (const next of member.route) {
    if (distanceM <= path.lengthM) break;
    distanceM -= path.lengthM;
    path = next.path;
  }
  if (distanceM <= path.lengthM) {
    const sample = sampleLane(path, distanceM);
    return { x: sample.position.x, z: sample.position.z, heading: sample.heading };
  }
  const end = sampleLane(path, path.lengthM);
  const extra = distanceM - path.lengthM;
  return {
    x: end.position.x - Math.sin(end.heading) * extra,
    z: end.position.z - Math.cos(end.heading) * extra,
    heading: end.heading,
  };
}

function cornerSpeed(member: TrafficMember, heading: number, length: number) {
  let distance = member.path.lengthM - member.distanceM;
  let cap = Infinity;
  const limit = (angle: number, ahead: number) => {
    const turn = Math.abs(wrapAngle(angle - heading));
    if (turn < 0.35) return;
    const pace = Math.max(3.6, 5.5 / turn);
    const braking = Math.max(0, ahead - length * 0.7);
    cap = Math.min(cap, Math.sqrt(pace * pace + 5 * braking + 3 * Math.min(braking, 12)));
  };
  limit(sampleLane(member.path, member.distanceM).heading, 0);
  for (const next of member.route) {
    if (distance > ROUTE_REACH_M) break;
    limit(sampleLane(next.path, 0).heading, distance);
    distance += next.path.lengthM;
  }
  return cap;
}

function steeringTarget(member: TrafficMember, remaining: number, lookahead: number) {
  if (!member.route.length) return routeAhead(member, Math.min(remaining, lookahead));
  let path = member.path;
  let cut = 0;
  for (const next of member.route) {
    if (remaining >= lookahead) break;
    const end = sampleLane(path, path.lengthM);
    const start = sampleLane(next.path, 0);
    const angle = wrapAngle(end.heading - start.heading);
    cut += (path.offsetM + next.path.offsetM) * Math.tan(angle / 2);
    path = next.path;
    remaining += path.lengthM;
  }
  return routeAhead(member, lookahead + clamp(cut, 0, 3.5));
}

/** Drivers hurry this much over their usual pace, for this long, after a shot. */
const ALARM_PACE = 1.5;
const ALARM_SECONDS = 9;
/** A dead car is cleared once the player is this far off, or after this long. */
const WRECK_CLEAR_M = 70;
const WRECK_SECONDS = 150;
/** In plain view a new car may only appear this far off, as a speck. */
const FAR_SPAWN_M = 180;
const FAR_SPAWN_LIMIT_M = 230;
/** Patrol cars may drive into view from no nearer than this. */
const OPEN_DISPATCH_M = 140;
/** A car in view past the despawn radius is kept until it is this far away. */
const LOST_M = 420;
/** A car caught on a wall tries this long, then backs out for a moment. */
const CAUGHT_SECONDS = 2.5;
const BACK_OUT_SECONDS = 1.8;
const BACK_OUT_MPS = 1.8;
/** Room a car needs behind it to back out. */
const BACK_OUT_M = 3;
/** After a jump this long the streets fill up again before anyone looks. */
const TELEPORT_M = 60;
const REFILL_SECONDS = 3;

/** Deterministic PRNG (mulberry32). Exported so tests can reproduce a run exactly. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 61), t ^ (t >>> 7));
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface TrafficMember {
  readonly id: string;
  readonly type: VehicleType;
  readonly vehicle: Vehicle;
  edge: RoadEdge;
  direction: TrafficDirection;
  lane: number;
  path: LanePath;
  distanceM: number;
  exitNodeId: string;
  targetSpeedMps: number;
  waitReason: TrafficWaitReason;
  reaction: TrafficReaction;
  hazardSeconds: number;
  hornCooldown: number;
  readonly impatient: boolean;
  stuckSeconds: number;
  /** Time spent pushing against something since it last backed out. */
  caughtSeconds: number;
  /** Time left backing out. */
  backOutSeconds: number;
  /** Time left getting away from gunfire. */
  alarmSeconds: number;
  /** How long the engine has been dead. */
  disabledSeconds: number;
  /**
   * Where the car goes after `path`, chosen before it gets there: streets come
   * in pieces a few metres long, so signals, queues and people are often on the
   * next one. Empty for a patrol under orders, which decides at every junction.
   */
  readonly route: NextLane[];
  /** Out of road in plain view: it waits there until nobody is looking. */
  stranded: boolean;
  /** Time spent held up by someone on foot who stays in the way. */
  personSeconds: number;
  /** Fastest pace that still leaves room for a car crossing the route. */
  crossingPace: number;
  crossingCheck: number;
  /** Time spent held up by a car across the route. */
  standoffSeconds: number;
  policeOrder?: PoliceOrder;
  /** Explicit spawns are not recycled by the density target; they are still bounded by focus. */
  manual: boolean;
}

interface SpawnCandidate {
  readonly edge: RoadEdge;
  readonly direction: TrafficDirection;
  readonly lane: number;
}

function byId(a: { readonly id: string }, b: { readonly id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function xzDistance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function pointSegmentDistanceSq(point: Vec2, start: Vec2, end: Vec2): number {
  const vx = end.x - start.x;
  const vz = end.z - start.z;
  const lengthSq = vx * vx + vz * vz;
  if (lengthSq <= 1e-12) {
    const dx = point.x - start.x;
    const dz = point.z - start.z;
    return dx * dx + dz * dz;
  }
  const t = Math.min(
    1,
    Math.max(0, ((point.x - start.x) * vx + (point.z - start.z) * vz) / lengthSq),
  );
  const dx = point.x - (start.x + vx * t);
  const dz = point.z - (start.z + vz * t);
  return dx * dx + dz * dz;
}

function edgeDistanceToPoint(edge: RoadEdge, point: Vec2): number {
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < edge.points.length - 1; index += 1) {
    const start = edge.points[index];
    const end = edge.points[index + 1];
    if (!start || !end) continue;
    best = Math.min(best, Math.sqrt(pointSegmentDistanceSq(point, start, end)));
  }
  return best;
}

function allowedDirections(edge: RoadEdge): readonly TrafficDirection[] {
  if (edge.oneway === "forward") return ["forward"];
  if (edge.oneway === "reverse") return ["reverse"];
  return ["forward", "reverse"];
}

function directionFromNode(
  edge: RoadEdge,
  nodeId: string,
  emergency = false,
): TrafficDirection | undefined {
  if (edge.from === nodeId && (edge.oneway !== "reverse" || emergency)) return "forward";
  if (edge.to === nodeId && (edge.oneway !== "forward" || emergency)) return "reverse";
  return undefined;
}

const NODE_ADVANCE_DISTANCE_M = 1.2;
/** How far ahead a car knows its route, in metres, unless it needs more to stop. */
const ROUTE_REACH_M = 45;
/** On roads faster than this a new car is already rolling when it appears. */
const ROLLING_START_MPS = 14;
/** After waiting this long for someone who stays put, a car noses past them. */
const PATIENCE_SECONDS = 6;
const CREEP_MPS = 2.4;

/** How often a car looks for others that cross its route, in seconds. */
const CROSSING_CHECK_SECONDS = 0.1;
/** The one that goes first still eases off to this. */
const CLOSE_PASS_MPS = 3.6;
/** Cars pass each other closer than they pass people, by this much. */
const CROSSING_TRIM_M = 0.25;
/** After waiting this long for a car that stays put, one noses past it. */
const STANDOFF_SECONDS = 2.5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Deterministic traffic controller. The injected graph is read-only; the injected
 * vehicle system is only a factory/registry. Traffic steps the vehicles it owns and
 * reads their contract state back each tick, so a replaced vehicle implementation
 * changes handling but not routing or right-of-way decisions.
 */
export function createTrafficSystem(options: TrafficSystemOptions): TrafficSystem {
  const config: TrafficConfig = { ...DEFAULT_TRAFFIC_CONFIG, ...options.config };
  const graph: RoadGraph = options.graph;
  const vehicles = options.vehicles;
  const clock = options.clock;
  const random = createSeededRandom(options.seed ?? 0x1a5b0a);
  const idPrefix = options.idPrefix ?? "traffic";
  const directionalLanes = (edge: RoadEdge) =>
    edge.oneway === "both" ? options.directionalLanes?.(edge) : undefined;
  const through =
    options.laneOpen &&
    createThroughRoutes(
      graph,
      config.laneWidthM,
      directionalLanes,
      options.laneOpen,
      options.laneHeight,
      options.openEnd,
    );
  let signalPlan: SignalPlan = buildSignalPlan(graph, config.signalTiming);
  const members = new Map<string, TrafficMember>();
  /** Rebuilt once per update instead of on every read of `state`. */
  let snapshots: TrafficVehicleSnapshot[] | undefined;
  let idCounter = 0;
  let densityMultiplier = 1;
  let spawnCooldown = 0;
  let disposed = false;
  let lastFocus: Vec2 | undefined;
  let refillSeconds = REFILL_SECONDS;
  const seen = (position: Vec3) => refillSeconds <= 0 && options.visible?.(position) === true;

  function nextVehicleId(): string {
    for (;;) {
      const id = `${idPrefix}-${idCounter}`;
      idCounter += 1;
      if (!vehicles.get(id)) return id;
    }
  }

  function currentDensity(): number {
    return clamp(densityForTimeOfDay(clock.state.timeOfDay) * densityMultiplier, 0, 1);
  }

  function currentTarget(): number {
    return Math.min(config.maxVehicles, Math.round(currentDensity() * config.maxVehicles));
  }

  function createMember(
    edge: RoadEdge,
    direction: TrafficDirection,
    lane: number,
    distanceM: number,
    type: VehicleType,
    manual: boolean,
  ): string | undefined {
    if (!isDrivableRoad(edge.class) && !(type === "police" && edge.class === "pedestrian"))
      return undefined;
    if (!allowedDirections(edge).includes(direction)) return undefined;
    const mapped = directionalLanes(edge);
    const laneCount = laneCountFor(edge, direction, mapped);
    if (laneCount <= 0) return undefined;
    const laneIndex = clamp(Math.floor(lane), 0, laneCount - 1);
    const path = createLanePath(edge, direction, laneIndex, config.laneWidthM, mapped);
    if (path.lengthM < 1) return undefined;
    const distance = clamp(distanceM, 0, Math.max(0, path.lengthM - 0.05));
    const sample = sampleLane(path, distance);
    const id = nextVehicleId();
    const vehicle = vehicles.spawn({
      id,
      type,
      position: sample.position,
      heading: sample.heading,
    });
    const member: TrafficMember = {
      id,
      type,
      vehicle,
      edge,
      direction,
      lane: laneIndex,
      path,
      distanceM: distance,
      exitNodeId: direction === "forward" ? edge.to : edge.from,
      targetSpeedMps: 0,
      waitReason: "none",
      reaction: "normal",
      hazardSeconds: 0,
      hornCooldown: 0,
      impatient: idCounter % 4 === 1,
      stuckSeconds: 0,
      caughtSeconds: 0,
      backOutSeconds: 0,
      alarmSeconds: 0,
      disabledSeconds: 0,
      route: [],
      stranded: false,
      personSeconds: 0,
      crossingPace: Infinity,
      crossingCheck: (idCounter % 6) * (CROSSING_CHECK_SECONDS / 6),
      standoffSeconds: 0,
      manual,
    };
    members.set(id, member);
    snapshots = undefined;
    return id;
  }

  function removeMember(id: string): boolean {
    const member = members.get(id);
    if (!member) return false;
    members.delete(id);
    snapshots = undefined;
    vehicles.despawn(id);
    return true;
  }

  function isRingEdge(edge: RoadEdge): boolean {
    return isRoundaboutNode(signalPlan, edge.from) && isRoundaboutNode(signalPlan, edge.to);
  }

  function departingFromNode(member: TrafficMember, nodeId: string, thresholdM: number): boolean {
    return (
      member.distanceM < thresholdM && (member.edge.from === nodeId || member.edge.to === nodeId)
    );
  }

  /** Collapse a member list into a weighted array so trunk roads are preferred. */
  function weightCandidates(
    candidates: readonly RoadEdge[],
    current: RoadEdge,
    type?: VehicleType,
  ): RoadEdge[] {
    let ordered = [...candidates].sort(byId);
    const preference = (edge: RoadEdge) =>
      type && options.routeWeight ? Math.max(0, options.routeWeight(type, edge)) : 1;
    const preferred = ordered.filter((edge) => preference(edge) > 0);
    if (preferred.length > 0) ordered = preferred;
    const result: RoadEdge[] = [];
    for (const edge of ordered) {
      let weight = 1;
      if (edge.class === "primary" || edge.class === "secondary") weight = 3;
      else if (edge.class === "tertiary" || edge.class === "trunk") weight = 2;
      if (edge.class === current.class) weight += 1;
      weight = Math.max(1, Math.round(weight * (preference(edge) || 1)));
      for (let copy = 0; copy < weight; copy += 1) result.push(edge);
    }
    return result;
  }

  function policeCanUse(member: TrafficMember, current: RoadEdge, edge: RoadEdge): boolean {
    return (
      edge.class === "pedestrian" &&
      member.type === "police" &&
      (member.policeOrder !== undefined || current.class === "pedestrian")
    );
  }

  /** Picks a way on for `member` from the end of `current` at `nodeId`. */
  function chooseNextEdge(
    member: TrafficMember,
    from: NextLane,
    nodeId: string,
  ): { edge: RoadEdge; direction: TrafficDirection; path?: LanePath } | undefined {
    const current = from.edge;
    const emergency = member.type === "police" && member.policeOrder !== undefined;
    let candidates = graph
      .outgoing(nodeId)
      .filter((edge) => isDrivableRoad(edge.class) || policeCanUse(member, current, edge));
    if (emergency) {
      const seen = new Set(candidates.map(({ id }) => id));
      for (const edge of graph.edges.values()) {
        if (seen.has(edge.id) || (edge.from !== nodeId && edge.to !== nodeId)) continue;
        if (!isDrivableRoad(edge.class) && !policeCanUse(member, current, edge)) continue;
        candidates.push(edge);
        seen.add(edge.id);
      }
    }
    if (candidates.length === 0) return undefined;
    if (member.policeOrder) {
      const start = graph.nodes.get(nodeId)?.position;
      if (start) {
        const route = planRoute(graph, start, member.policeOrder.position, {
          maxSnapDistanceM: 100,
          maxExpansions: 1000,
        });
        const edge = candidates.find(({ id }) => id === route.edgeIds[0]);
        const direction = edge && directionFromNode(edge, nodeId, emergency);
        if (edge && direction) return { edge, direction };
        // Already at the node closest to the suspect: turn into the street they are on.
        if (route.edgeIds.length === 0) {
          const target = member.policeOrder.position;
          let best: { edge: RoadEdge; direction: TrafficDirection } | undefined;
          let bestDistance = 60;
          for (const candidate of candidates) {
            const way = directionFromNode(candidate, nodeId, emergency);
            if (!way) continue;
            const distance = distanceToPolyline(candidate.points, target);
            if (distance >= bestDistance) continue;
            best = { edge: candidate, direction: way };
            bestDistance = distance;
          }
          if (best) return best;
        }
      }
    }
    const turns =
      !emergency && through
        ? through.choices(from.path, nodeId, candidates, member.type)
        : undefined;
    if (turns) candidates = [...turns.keys()];
    if (!candidates.length) return undefined;
    const withoutUturn = candidates.filter((edge) => edge.id !== current.id);
    if (withoutUturn.length > 0) candidates = withoutUturn;
    const sameLayer = candidates.filter((edge) => edge.layer === current.layer);
    if (sameLayer.length > 0) candidates = sameLayer;

    if (isRoundaboutNode(signalPlan, nodeId)) {
      const ring = candidates.filter((edge) => isRingEdge(edge));
      const exits = candidates.filter((edge) => !isRingEdge(edge));
      if (isRingEdge(current)) {
        if (exits.length > 0 && random() < 0.5) candidates = exits;
        else if (ring.length > 0) candidates = ring;
      } else if (ring.length > 0) {
        candidates = ring;
      }
    }

    const weighted = weightCandidates(candidates, current, member.type);
    const pick = weighted[Math.min(weighted.length - 1, Math.floor(random() * weighted.length))];
    if (!pick) return undefined;
    const direction = directionFromNode(pick, nodeId, emergency);
    if (!direction) return undefined;
    return { edge: pick, direction, path: turns?.get(pick) };
  }

  const exitOf = ({ edge, direction }: Pick<NextLane, "edge" | "direction">) =>
    direction === "forward" ? edge.to : edge.from;

  function nextLane(member: TrafficMember): NextLane | undefined {
    const from = member.route.at(-1) ?? member;
    const next = chooseNextEdge(member, from, exitOf(from));
    if (!next) return undefined;
    if (next.path) return { ...next, lane: next.path.lane, path: next.path };
    const mapped = directionalLanes(next.edge);
    const laneCount = laneCountFor(next.edge, next.direction, mapped);
    const lane = Math.max(0, Math.min(from.lane, laneCount - 1));
    const path = createLanePath(next.edge, next.direction, lane, config.laneWidthM, mapped);
    return { ...next, lane, path };
  }

  /** Metres a car looks ahead: far enough to stop, even at motorway pace. */
  function reachFor(member: TrafficMember): number {
    const speed = member.vehicle.state.speedMps;
    return Math.max(ROUTE_REACH_M, (speed * speed) / (2 * config.followDecelMps2) + 18);
  }

  /** Extends the route as far as the car looks ahead, dropping streets that have streamed out. */
  function planAhead(member: TrafficMember): void {
    const { route } = member;
    if (member.policeOrder) {
      route.length = 0;
      return;
    }
    const gone = route.findIndex(({ edge }) => graph.edges.get(edge.id) !== edge);
    if (gone >= 0) route.length = gone;
    let covered = member.path.lengthM - member.distanceM;
    for (const { path } of route) covered += path.lengthM;
    const reach = reachFor(member);
    while (covered < reach && route.length < 16) {
      const next = nextLane(member);
      if (!next) return;
      route.push(next);
      covered += next.path.lengthM;
    }
  }

  function advanceMember(member: TrafficMember): void {
    const next = member.route.shift() ?? nextLane(member);
    if (!next) {
      member.stranded = seen(member.vehicle.state.position);
      if (!member.stranded) removeMember(member.id);
      return;
    }
    member.stranded = false;
    const leftover = Math.max(0, member.distanceM - member.path.lengthM);
    member.edge = next.edge;
    member.direction = next.direction;
    member.lane = next.lane;
    member.path = next.path;
    member.exitNodeId = exitOf(next);
    member.distanceM = clamp(leftover, 0, Math.max(0, member.path.lengthM - 0.01));
  }

  let seedCache:
    { x: number; z: number; graphNodes: number; node: RoadNode | undefined } | undefined;

  /**
   * The node nearest `focus` that a car can leave by. The nearest node of all
   * can sit on a pedestrian street kept in the graph for police access (Rua
   * Augusta, Rua Garrett), and a search seeded there never reaches a carriageway,
   * which left Baixa and Chiado without traffic (R7 C9).
   */
  function drivableSeed(focus: Vec2): RoadNode | undefined {
    const nearest = graph.nearestNode(focus, config.spawnRadiusM + 120);
    if (!nearest) return undefined;
    if (incidentTo(nearest.id).length > 0) return nearest;
    if (
      seedCache &&
      seedCache.graphNodes === graph.nodes.size &&
      Math.hypot(seedCache.x - focus.x, seedCache.z - focus.z) < 12
    )
      return seedCache.node;
    let best: RoadNode | undefined;
    let bestDistance = config.spawnRadiusM + 120;
    for (const node of graph.nodes.values()) {
      const distance = xzDistance(node.position, focus);
      if (distance >= bestDistance) continue;
      if (!incidentTo(node.id).length) continue;
      best = node;
      bestDistance = distance;
    }
    seedCache = { x: focus.x, z: focus.z, graphNodes: graph.nodes.size, node: best };
    return best;
  }

  let incidentEdges: { of: RoadGraph["edges"]; byNode: Map<string, RoadEdge[]> } | undefined;
  /** Drivable streets touching a node, including one-way streets that only enter it. */
  function incidentTo(nodeId: string): readonly RoadEdge[] {
    if (incidentEdges?.of !== graph.edges) {
      const byNode = new Map<string, RoadEdge[]>();
      for (const edge of graph.edges.values()) {
        if (!isDrivableRoad(edge.class)) continue;
        for (const id of edge.from === edge.to ? [edge.from] : [edge.from, edge.to]) {
          const list = byNode.get(id);
          if (list) list.push(edge);
          else byNode.set(id, [edge]);
        }
      }
      incidentEdges = { of: graph.edges, byNode };
    }
    return incidentEdges.byNode.get(nodeId) ?? [];
  }

  function collectSpawnCandidates(focus: Vec2, includePassingRoads = false): SpawnCandidate[] {
    const radius =
      options.visible && !includePassingRoads ? FAR_SPAWN_LIMIT_M : config.spawnRadiusM;
    const seedNode = drivableSeed(focus);
    if (!seedNode) return [];
    const visited = new Set<string>([seedNode.id]);
    const edgeIds = new Map<string, RoadEdge>();
    const queue: RoadNode[] = [seedNode];
    const nodeLimit = 512;
    // Streets cut off from the nearest one, as around the Glória funicular, need
    // cars too. A patrol must be able to drive to the player, so it stays joined.
    if (!includePassingRoads) {
      const near = [...graph.nodes.values()]
        .filter(({ id, position }) => incidentTo(id).length && xzDistance(position, focus) < radius)
        .sort((a, b) => xzDistance(a.position, focus) - xzDistance(b.position, focus));
      for (const node of near) {
        if (visited.size >= nodeLimit) break;
        if (visited.has(node.id)) continue;
        visited.add(node.id);
        queue.push(node);
      }
    }
    for (let head = 0; head < queue.length && head < nodeLimit; head += 1) {
      const node = queue[head];
      if (!node) continue;
      for (const edge of incidentTo(node.id)) {
        edgeIds.set(edge.id, edge);
        const otherId = edge.from === node.id ? edge.to : edge.from;
        if (visited.has(otherId)) continue;
        const other = graph.nodes.get(otherId);
        if (!other) continue;
        if (xzDistance(other.position, focus) > radius + config.spawnClearanceM) {
          continue;
        }
        visited.add(otherId);
        queue.push(other);
      }
    }

    const candidates: SpawnCandidate[] = [];
    for (const edge of [...edgeIds.values()].sort(byId)) {
      if (edgeDistanceToPoint(edge, focus) > radius) continue;
      // A long street may pass the player and still have room at its far end.
      if (
        !includePassingRoads &&
        edge.points.every((point) => xzDistance(point, focus) < config.spawnClearanceM)
      )
        continue;
      const mapped = directionalLanes(edge);
      for (const direction of allowedDirections(edge)) {
        const laneCount = laneCountFor(edge, direction, mapped);
        for (let lane = 0; lane < laneCount; lane += 1) {
          candidates.push({ edge, direction, lane });
        }
      }
    }
    return candidates;
  }

  function laneClear(candidate: SpawnCandidate, distanceM: number): boolean {
    for (const member of members.values()) {
      if (member.edge.id !== candidate.edge.id) continue;
      if (member.direction !== candidate.direction || member.lane !== candidate.lane) continue;
      if (Math.abs(member.distanceM - distanceM) < config.spawnMinGapM) return false;
    }
    return true;
  }

  /** Speed at which a new car joins a fast road, or 0 where it may start from rest. */
  function rollingStart(edge: RoadEdge, type: VehicleType): number {
    if (!options.launch) return 0;
    const cruise = cruiseSpeedMps(edge, type, weatherSpeedFactor(clock.state.weather));
    return cruise > ROLLING_START_MPS ? cruise * 0.85 : 0;
  }

  /** Whether a car can appear at speed without cutting anyone up. */
  function clearToRoll(
    at: { readonly position: Vec3; readonly heading: number },
    focus: Vec2,
    pace: number,
  ): boolean {
    const ahead = (point: Vec2) =>
      -Math.sin(at.heading) * (point.x - at.position.x) -
      Math.cos(at.heading) * (point.z - at.position.z);
    const stop = (from: number, to: number) =>
      Math.max(0, from * from - to * to) / (2 * config.followDecelMps2);
    if (
      ahead(focus) > 0 &&
      xzDistance(at.position, focus) < config.spawnMinGapM + pace + stop(pace, 0)
    )
      return false;
    for (const { vehicle } of members.values()) {
      const { position, heading, speedMps } = vehicle.state;
      if (Math.abs(wrapAngle(heading - at.heading)) > 0.8) continue;
      const speed = Math.max(0, speedMps);
      const [behind, front] = ahead(position) > 0 ? [pace, speed] : [speed, pace];
      if (xzDistance(position, at.position) < config.spawnMinGapM + behind + stop(behind, front))
        return false;
    }
    return true;
  }

  function trySpawn(candidates: readonly SpawnCandidate[], focus: Vec2): string | undefined {
    if (candidates.length === 0) return undefined;
    const attempts = options.visible ? 14 : 8;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const candidate =
        candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
      if (!candidate) return undefined;
      const path = createLanePath(
        candidate.edge,
        candidate.direction,
        candidate.lane,
        config.laneWidthM,
        directionalLanes(candidate.edge),
      );
      if (path.lengthM < 12) continue;
      const distance = 6 + random() * Math.max(0, path.lengthM - 12);
      const sample = sampleLane(path, distance);
      const focusDistance = xzDistance(sample.position, focus);
      const far = attempt >= 8;
      if (focusDistance < (far ? FAR_SPAWN_M : config.spawnClearanceM)) continue;
      if (focusDistance > (far ? FAR_SPAWN_LIMIT_M : config.spawnRadiusM)) continue;
      if (!laneClear(candidate, distance)) continue;
      const roll = random();
      const type =
        options.chooseType?.(sample.position, roll, candidate.edge) ??
        TRAFFIC_TYPE_MIX[Math.floor(roll * TRAFFIC_TYPE_MIX.length)] ??
        "hatchback";
      if (through && !through.permits(candidate.edge, candidate.direction, candidate.lane, type))
        continue;
      if (
        [...members.values()].some(
          ({ vehicle, type: other }) =>
            xzDistance(vehicle.state.position, sample.position) <
            (vehicleProfile(type).lengthM + vehicleProfile(other).lengthM) / 2 + 1,
        )
      )
        continue;
      if (!far && seen(sample.position)) continue;
      const pace = rollingStart(candidate.edge, type);
      if (pace && !clearToRoll(sample, focus, pace)) continue;
      const id = createMember(
        candidate.edge,
        candidate.direction,
        candidate.lane,
        distance,
        type,
        false,
      );
      if (id && pace) options.launch?.(id, pace);
      if (id) return id;
    }
    return undefined;
  }

  function dispatchPolice(focus: Vec2, blockadeAt?: Vec2): string | undefined {
    if (disposed) return undefined;
    const candidates = collectSpawnCandidates(focus, true);
    let best: { candidate: SpawnCandidate; distanceM: number } | undefined;
    let bestScore = blockadeAt ? 45 : Infinity;
    const height = graph.nearestNode(focus, 80)?.position.y;
    for (const candidate of candidates) {
      const path = createLanePath(
        candidate.edge,
        candidate.direction,
        candidate.lane,
        config.laneWidthM,
        directionalLanes(candidate.edge),
      );
      if (path.lengthM < 9) continue;
      const closest = projectOnLane(path, blockadeAt ?? focus).distanceM;
      for (const offset of blockadeAt ? [0] : [-46, -26, 0]) {
        const distanceM = clamp(closest + offset, 4, path.lengthM - 4);
        const { position: at, heading } = sampleLane(path, distanceM);
        const distance = xzDistance(at, focus);
        if (distance < (blockadeAt ? 52 : 35) || distance > config.spawnRadiusM) continue;
        const facing =
          ((at.x - focus.x) * Math.sin(heading) + (at.z - focus.z) * Math.cos(heading)) / distance;
        const score = blockadeAt
          ? xzDistance(at, blockadeAt)
          : distance + 36 * (1 - facing) + 10 * Math.abs(at.y - (height ?? at.y));
        if (score >= bestScore || !laneClear(candidate, distanceM)) continue;
        if (distance < OPEN_DISPATCH_M && seen(at)) continue;
        if ([...members.values()].some(({ vehicle }) => xzDistance(vehicle.state.position, at) < 6))
          continue;
        bestScore = score;
        best = { candidate, distanceM };
      }
    }
    if (!best) return undefined;
    const { edge, direction, lane } = best.candidate;
    const id = createMember(edge, direction, lane, best.distanceM, "police", true);
    const member = id && members.get(id);
    if (member && blockadeAt) member.policeOrder = { mode: "blockade", position: blockadeAt };
    return id;
  }

  function roundaboutBlocked(member: TrafficMember): boolean {
    if (isRingEdge(member.edge)) return false;
    for (const other of members.values()) {
      if (other.id === member.id) continue;
      if (!isRingEdge(other.edge)) continue;
      if (other.exitNodeId === member.exitNodeId) {
        if (other.path.lengthM - other.distanceM < config.roundaboutClearanceM) return true;
      } else if (departingFromNode(other, member.exitNodeId, config.roundaboutClearanceM)) {
        return true;
      }
    }
    return false;
  }

  function isClaimableJunction(nodeId: string): boolean {
    const junctions = junctionAt(signalPlan, nodeId);
    if (junctions.length === 0) return false;
    if (junctions.some((junction) => junction.kind === "roundabout")) return false;
    return !junctions.some((junction) => junction.trafficLightIds.length > 0);
  }

  function intersectionClaimed(member: TrafficMember): boolean {
    if (!isClaimableJunction(member.exitNodeId)) return false;
    const mine = member.path.lengthM - member.distanceM;
    for (const other of members.values()) {
      if (other.id === member.id) continue;
      if (other.exitNodeId === member.exitNodeId) {
        const theirs = other.path.lengthM - other.distanceM;
        if (theirs >= config.intersectionClaimDistanceM) continue;
        if (theirs < mine - 0.5) return true;
        if (Math.abs(theirs - mine) <= 0.5 && other.id < member.id) return true;
      } else if (departingFromNode(other, member.exitNodeId, 3)) {
        return true;
      }
    }
    return false;
  }

  function leaderFor(
    member: TrafficMember,
    laneMembers: readonly TrafficMember[],
  ): TrafficMember | undefined {
    let leader: TrafficMember | undefined;
    for (const other of laneMembers) {
      if (other.id === member.id) continue;
      if (other.distanceM <= member.distanceM + 0.01) continue;
      if (!leader || other.distanceM < leader.distanceM) leader = other;
    }
    return leader;
  }

  /** Whether a car can back up without running into anyone. */
  function clearBehind(member: TrafficMember, obstacles: readonly TrafficObstacle[]): boolean {
    const { position, heading } = member.vehicle.state;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const halfWidth = TRAFFIC_HALF_WIDTH_M[member.type];
    const reach = vehicleProfile(member.type).lengthM / 2 + BACK_OUT_M;
    const free = (at: Vec3, halfLength: number, otherHalfWidth: number, facing = heading) => {
      if (Math.abs(at.y - position.y) > 2.8) return true;
      const dx = at.x - position.x;
      const dz = at.z - position.z;
      const behind = dx * sin + dz * cos;
      const across = Math.abs(dx * cos - dz * sin);
      const c = Math.abs(Math.cos(facing - heading));
      const s = Math.abs(Math.sin(facing - heading));
      return (
        behind < 0 ||
        behind > reach + c * halfLength + s * otherHalfWidth ||
        across > halfWidth + s * halfLength + c * otherHalfWidth + 0.3
      );
    };
    for (const other of members.values()) {
      if (other === member) continue;
      const { position: at, heading: facing } = other.vehicle.state;
      const halfLength = vehicleProfile(other.type).lengthM / 2;
      if (!free(at, halfLength, TRAFFIC_HALF_WIDTH_M[other.type], facing)) return false;
    }
    return obstacles.every((obstacle) =>
      free(obstacle.position, obstacle.halfLength, obstacle.halfWidth, obstacle.heading),
    );
  }

  function sweepOf(member: TrafficMember): HazardSweep {
    const { position, heading } = member.vehicle.state;
    return {
      halfWidth: TRAFFIC_HALF_WIDTH_M[member.type],
      at: (ahead) =>
        ahead <= 0 ? { x: position.x, z: position.z, heading } : routeAhead(member, ahead),
    };
  }

  /** Metres `member` can drive before it meets the other car, or undefined if it never does. */
  function meets(member: TrafficMember, other: TrafficMember): number | undefined {
    const { position, velocity, heading } = other.vehicle.state;
    const { speedMps } = member.vehicle.state;
    return sweepContact(
      sweepOf(member),
      vehicleProfile(member.type).lengthM,
      {
        kind: "parked",
        position,
        velocity,
        heading,
        halfLength: vehicleProfile(other.type).lengthM / 2,
        halfWidth: TRAFFIC_HALF_WIDTH_M[other.type] - CROSSING_TRIM_M,
      },
      hazardReach(speedMps, 10),
      speedMps,
    );
  }

  /**
   * Pace that leaves room for cars crossing the route, which no lane or junction
   * claim covers: one swinging wide round a bend, or turning out of a side
   * street. Both cars compare the same pair of distances, so only one waits.
   */
  function crossingPace(member: TrafficMember, leader: TrafficMember | undefined): number {
    const mine = member.vehicle.state;
    const speed = Math.max(0, mine.speedMps);
    let pace = Infinity;
    for (const other of members.values()) {
      if (other === member || other === leader) continue;
      const theirs = other.vehicle.state;
      if (Math.abs(theirs.position.y - mine.position.y) > 2.8) continue;
      const reach =
        2 * Math.max(0, speed) +
        2 * Math.abs(theirs.speedMps) +
        12 +
        (vehicleProfile(member.type).lengthM + vehicleProfile(other.type).lengthM) / 2;
      const dx = theirs.position.x - mine.position.x;
      const dz = theirs.position.z - mine.position.z;
      if (dx * dx + dz * dz > reach * reach) continue;
      const contact = meets(member, other);
      if (contact === undefined) continue;
      if (member.policeOrder && !other.policeOrder && Math.abs(theirs.speedMps) > 1) continue;
      if (!other.policeOrder || member.policeOrder) {
        const back = theirs.integrity > 0 ? meets(other, member) : undefined;
        if (
          back !== undefined &&
          (Math.abs(contact - back) > 0.8 ? contact < back : byId(member, other) < 0)
        ) {
          pace = Math.min(pace, Math.max(CLOSE_PASS_MPS, stopSpeedMps(contact, 4.1)));
          continue;
        }
      }
      const along =
        -Math.sin(mine.heading) * theirs.velocity.x - Math.cos(mine.heading) * theirs.velocity.z;
      pace = Math.min(
        pace,
        stopSpeedMps(Math.max(0, contact - 2.5), 4.1) + Math.max(0, along) * 0.85,
      );
    }
    return pace;
  }

  function controlMember(
    member: TrafficMember,
    laneMembers: readonly TrafficMember[],
    byLane: ReadonlyMap<string, readonly TrafficMember[]>,
    elapsedSeconds: number,
    weatherFactor: number,
    deltaSeconds: number,
    obstacles: readonly TrafficObstacle[],
  ): void {
    const vehicle = member.vehicle;
    const state = vehicle.state;
    const order = member.policeOrder;
    if (state.driverId !== null) return;
    if (state.integrity === 0) {
      member.stuckSeconds = member.caughtSeconds = member.backOutSeconds = 0;
      member.disabledSeconds += deltaSeconds;
      member.targetSpeedMps = 0;
      member.waitReason = "disabled";
      member.reaction = "normal";
      vehicle.setInputs({ throttle: 0, steering: 0, brake: 0.6, handbrake: true, horn: false });
      vehicle.step(deltaSeconds);
      return;
    }
    member.disabledSeconds = 0;
    if (member.stranded) {
      member.targetSpeedMps = 0;
      vehicle.setInputs({ throttle: 0, steering: 0, brake: 1, handbrake: false, horn: false });
      vehicle.step(deltaSeconds);
      advanceMember(member);
      return;
    }
    member.alarmSeconds = Math.max(0, member.alarmSeconds - deltaSeconds);
    const alarmed = member.alarmSeconds > 0 && !order;

    planAhead(member);
    const remaining = Math.max(0, member.path.lengthM - member.distanceM);
    const speed = Math.max(0, state.speedMps);
    const contraflow = !allowedDirections(member.edge).includes(member.direction);
    const emergencyStreet = member.type === "police" && member.edge.class === "pedestrian";
    const cruise = emergencyStreet
      ? Math.max(cruiseSpeedMps(member.edge, member.type, weatherFactor), 4.8 * weatherFactor)
      : cruiseSpeedMps(member.edge, member.type, weatherFactor);
    const profile = vehicleProfile(member.type);
    const hazard = assessTrafficHazards(
      state,
      profile.lengthM,
      order?.contact ? obstacles.filter(({ kind }) => kind !== "player") : obstacles,
      sweepOf(member),
    );
    let desired = alarmed ? cruise * ALARM_PACE : hazard.closeBehind ? cruise * 1.14 : cruise;
    if (order) desired = order.mode === "search" ? cruise * 0.75 : Math.max(12, cruise * 1.4);
    if (emergencyStreet) desired = Math.min(desired, 5.2 * weatherFactor);
    if (contraflow) desired = Math.min(desired, 5.6 * weatherFactor);
    if (!order) desired = Math.min(desired, cornerSpeed(member, state.heading, profile.lengthM));
    let reason: TrafficWaitReason = "none";
    const limit = (value: number, why: TrafficWaitReason) => {
      if (value < desired - 1e-6) {
        desired = Math.max(0, value);
        reason = why;
      }
    };

    if (
      junctionAt(signalPlan, member.exitNodeId).length > 0 &&
      !isRingEdge(member.edge) &&
      remaining < 14
    ) {
      desired = Math.min(desired, 6);
    }

    // The car in front, on this piece of street or further along the route.
    let leader = leaderFor(member, laneMembers);
    let leaderAhead = leader ? leader.distanceM - member.distanceM : 0;
    let start = remaining;
    const reach = reachFor(member);
    for (const next of leader ? [] : member.route) {
      if (start > reach) break;
      for (const other of byLane.get(laneKey(next.edge.id, next.direction, next.lane)) ?? [])
        if (other !== member && (!leader || start + other.distanceM < leaderAhead)) {
          leader = other;
          leaderAhead = start + other.distanceM;
        }
      if (leader) break;
      start += next.path.lengthM;
    }
    if (leader) {
      const gap = leaderAhead - 0.5 * (vehicleProfile(leader.type).lengthM + profile.lengthM);
      if (gap < 50) {
        limit(
          followingSpeedMps(Math.max(0, gap - config.minGapM), config.followDecelMps2),
          "leader",
        );
        if (gap < 10) limit(Math.max(0, leader.vehicle.state.speedMps), "leader");
      } else if (gap < reach) {
        const room = followingSpeedMps(gap - config.minGapM, config.followDecelMps2);
        limit(Math.hypot(room, leader.vehicle.state.speedMps), "leader");
      }
    }

    member.crossingCheck -= deltaSeconds;
    if (member.crossingCheck <= 0) {
      member.crossingCheck += CROSSING_CHECK_SECONDS;
      member.crossingPace = crossingPace(member, leader);
    }
    if (speed < 0.6 && member.crossingPace < 0.6) member.standoffSeconds += deltaSeconds;
    else if (member.crossingPace > CREEP_MPS) member.standoffSeconds = 0;
    limit(
      member.standoffSeconds > STANDOFF_SECONDS
        ? Math.max(member.crossingPace, CREEP_MPS)
        : member.crossingPace,
      "intersection",
    );

    // The first signal on the route that is not green.
    let toSignal = remaining;
    let approach: Pick<NextLane, "edge" | "direction"> = member;
    for (let index = 0; !order?.contact && toSignal < config.signalLookaheadM; index += 1) {
      const aspect = approachAspect(signalPlan, exitOf(approach), approach.edge.id, elapsedSeconds);
      if (aspect !== "green") {
        if (aspect === "red" || toSignal > 6)
          limit(stopSpeedMps(Math.max(0, toSignal - 1.5), config.followDecelMps2), "signal");
        break;
      }
      const next = member.route[index];
      if (!next) break;
      toSignal += next.path.lengthM;
      approach = next;
    }

    if (isRoundaboutNode(signalPlan, member.exitNodeId)) {
      if (remaining < config.roundaboutYieldDistanceM && roundaboutBlocked(member)) {
        limit(stopSpeedMps(Math.max(0, remaining - 1.5), config.followDecelMps2), "roundabout");
      }
    } else if (remaining < config.intersectionClaimDistanceM && intersectionClaimed(member)) {
      limit(stopSpeedMps(Math.max(0, remaining - 2), config.followDecelMps2), "intersection");
    }

    const beingBlocked = hazard.pace < desired && hazard.brakeFor !== undefined;
    // Someone who stays put gets nudged: a car nosing forward makes people step
    // aside. The player, trams and parked cars are always waited for.
    const waitsForPerson =
      hazard.pace < 0.6 && speed < 0.6 && hazard.brakeFor?.kind === "pedestrian";
    if (waitsForPerson || (hazard.person && member.personSeconds > PATIENCE_SECONDS))
      member.personSeconds += deltaSeconds;
    else if (!hazard.person) member.personSeconds = 0;
    limit(
      member.personSeconds > PATIENCE_SECONDS && hazard.brakeFor?.kind === "pedestrian"
        ? Math.max(hazard.pace, CREEP_MPS)
        : hazard.pace,
      "hazard",
    );
    limit(hazard.caution, "hazard");
    if (
      order?.mode === "intercept" &&
      order.contact &&
      xzDistance(state.position, order.position) < 14
    )
      desired = Math.min(desired, 4);
    if (order?.mode === "blockade") desired = 0;
    // Pull up a car length behind a suspect on this lane instead of overtaking them.
    if (
      order &&
      order.mode !== "intercept" &&
      order.mode !== "blockade" &&
      (order.suspectSpeedMps ?? 0) < 4
    ) {
      const suspect = projectOnLane(member.path, order.position);
      const ahead = suspect.distanceM - member.distanceM;
      const sameLane =
        Math.abs(suspect.outsideM) < 0.2 && Math.abs(suspect.lateralM) < config.laneWidthM * 1.4;
      if (sameLane && ahead > -3 && ahead < 40)
        limit(stopSpeedMps(Math.max(0, ahead - 6.5), config.followDecelMps2), "hazard");
    }
    const playerInWay = beingBlocked && hazard.brakeFor?.kind === "player";
    member.hazardSeconds = playerInWay ? member.hazardSeconds + deltaSeconds : 0;
    member.hornCooldown = Math.max(0, member.hornCooldown - deltaSeconds);
    const angry = playerInWay && member.impatient && member.hazardSeconds > 1.3;
    const shouldHonk =
      playerInWay && member.hornCooldown === 0 && member.hazardSeconds > (angry ? 1.3 : 2.5);
    if (shouldHonk) member.hornCooldown = angry ? 1.8 : 5;
    member.reaction = angry
      ? "angry"
      : beingBlocked
        ? hazard.swerve !== 0
          ? "swerve"
          : "yield"
        : hazard.closeBehind || alarmed
          ? "flee"
          : "normal";
    member.targetSpeedMps = desired;
    member.waitReason = reason !== "none" && desired < cruise - 0.15 ? reason : "none";

    const steeringReach = member.type === "van" ? 1.8 : 1.5;
    const lookahead = Math.min(
      18,
      Math.max(
        profile.lengthM * steeringReach,
        config.lookaheadBaseM + speed * config.lookaheadPerSpeed,
      ),
    );
    const target = steeringTarget(member, remaining, lookahead);
    const sideShift = beingBlocked && remaining > 8 ? hazard.swerve : 0;
    const targetX = order ? order.position.x - state.position.x : 0;
    const targetZ = order ? order.position.z - state.position.z : 0;
    const targetHeading = Math.atan2(-targetX, -targetZ);
    const ram =
      order?.mode === "pursuit" &&
      order.contact &&
      Math.hypot(targetX, targetZ) < 19 &&
      Math.abs(wrapAngle(targetHeading - state.heading)) < 0.5;
    const desiredHeading = Math.atan2(
      -(target.x + Math.cos(target.heading) * sideShift - state.position.x),
      -(target.z - Math.sin(target.heading) * sideShift - state.position.z),
    );
    const steering = clamp(
      -wrapAngle((ram ? targetHeading : desiredHeading) - state.heading) *
        config.steerGain *
        (member.type === "van" ? 1.35 : 1),
      -1,
      1,
    );
    let throttle = 0;
    let brake = 0;
    if (desired > speed + 0.1) throttle = Math.min(1, (desired - speed) * config.throttleGain);
    else if (desired < speed - 0.1) brake = Math.min(1, (speed - desired) * config.brakeGain);
    // Held at a stop: without it a car waiting on one of Lisbon's slopes rolls back.
    if (desired < 0.2 && speed < 0.6) brake = 1;

    member.backOutSeconds = Math.max(0, member.backOutSeconds - deltaSeconds);
    const backingOut = member.backOutSeconds > 0;
    if (backingOut) {
      const room = clearBehind(member, obstacles);
      throttle = room && state.speedMps > -BACK_OUT_MPS ? -0.7 : 0;
      brake = room ? 0 : 1;
    }

    vehicle.setInputs({
      throttle,
      steering: backingOut ? -steering : steering,
      brake,
      handbrake: order?.mode === "blockade",
      horn: shouldHonk,
    });
    vehicle.step(deltaSeconds);

    const projection = projectOnLane(member.path, vehicle.state.position);
    member.distanceM = Math.max(
      member.distanceM,
      Math.min(member.path.lengthM, projection.distanceM),
    );
    const next = member.route[0];
    const leaving =
      next && reason === "none" && remaining < lookahead && Math.abs(projection.lateralM) > 0.5
        ? projectOnLane(next.path, vehicle.state.position)
        : undefined;
    if (
      member.distanceM >= member.path.lengthM - NODE_ADVANCE_DISTANCE_M ||
      (leaving &&
        leaving.distanceM > 0 &&
        Math.abs(leaving.lateralM) < Math.abs(projection.lateralM))
    )
      advanceMember(member);

    const actualSpeed = Math.abs(vehicle.state.speedMps);
    if (desired <= 1 || (!backingOut && actualSpeed > 2))
      member.stuckSeconds = member.caughtSeconds = 0;
    else if (backingOut || actualSpeed < 0.15) member.stuckSeconds += deltaSeconds;
    // A patrol car leaning on the suspect's car is where it wants to be.
    const holdsSuspect = order?.contact && xzDistance(state.position, order.position) < 8;
    if (backingOut || holdsSuspect || actualSpeed >= 0.15) member.caughtSeconds = 0;
    else if (desired > 1) member.caughtSeconds += deltaSeconds;
    if (member.caughtSeconds > CAUGHT_SECONDS) {
      member.caughtSeconds = 0;
      if (clearBehind(member, obstacles)) member.backOutSeconds = BACK_OUT_SECONDS;
    }
  }

  function snapshot(member: TrafficMember): TrafficVehicleSnapshot {
    const state = member.vehicle.state;
    return {
      id: member.id,
      type: member.type,
      edgeId: member.edge.id,
      direction: member.direction,
      lane: member.lane,
      laneCount: member.path.laneCount,
      distanceM: member.distanceM,
      edgeLengthM: member.path.lengthM,
      remainingM: Math.max(0, member.path.lengthM - member.distanceM),
      targetSpeedMps: member.targetSpeedMps,
      speedMps: Math.abs(state.speedMps),
      position: state.position,
      heading: state.heading,
      waitReason: member.waitReason,
      reaction: member.reaction,
      ...(member.policeOrder ? { policeMode: member.policeOrder.mode } : {}),
    };
  }

  function report(spawned: number, despawned: number): TrafficUpdateReport {
    return {
      activeCount: members.size,
      targetCount: currentTarget(),
      density: currentDensity(),
      timeOfDay: clock.state.timeOfDay,
      spawned,
      despawned,
    };
  }

  function update(
    deltaSeconds: number,
    focus: Vec2,
    obstacles: readonly TrafficObstacle[] = [],
  ): TrafficUpdateReport {
    if (disposed || !(deltaSeconds > 0) || !Number.isFinite(deltaSeconds)) {
      return report(0, 0);
    }
    const delta = Math.min(deltaSeconds, 0.25);
    const elapsedSeconds = clock.state.elapsedSeconds;
    const weatherFactor = weatherSpeedFactor(clock.state.weather);
    const target = currentTarget();
    if (lastFocus && xzDistance(lastFocus, focus) > TELEPORT_M) refillSeconds = REFILL_SECONDS;
    lastFocus = { x: focus.x, z: focus.z };
    let despawned = 0;
    let spawned = 0;

    const ordered = [...members.values()].sort(byId);
    const removals = new Set<string>();
    for (const member of ordered) {
      const { driverId, position } = member.vehicle.state;
      if (driverId !== null) continue;
      const away = xzDistance(position, focus);
      if (away > config.despawnRadiusM && (away > LOST_M || !seen(position)))
        removals.add(member.id);
    }
    if (members.size - removals.size > target) {
      const surplus = ordered
        .filter(
          (member) =>
            !member.manual &&
            !removals.has(member.id) &&
            member.vehicle.state.driverId === null &&
            member.vehicle.state.integrity > 0 &&
            !seen(member.vehicle.state.position),
        )
        .sort((a, b) => {
          const distance =
            xzDistance(b.vehicle.state.position, focus) -
            xzDistance(a.vehicle.state.position, focus);
          return distance !== 0 ? distance : byId(a, b);
        });
      let excess = members.size - removals.size - target;
      for (const member of surplus) {
        if (excess <= 0) break;
        removals.add(member.id);
        excess -= 1;
      }
    }
    for (const member of ordered) {
      if (member.vehicle.state.integrity > 0) {
        if (member.stuckSeconds > config.stuckSeconds && !seen(member.vehicle.state.position))
          removals.add(member.id);
        continue;
      }
      if (
        member.disabledSeconds > config.stuckSeconds &&
        (member.disabledSeconds > WRECK_SECONDS ||
          xzDistance(member.vehicle.state.position, focus) > WRECK_CLEAR_M) &&
        !seen(member.vehicle.state.position)
      )
        removals.add(member.id);
    }
    for (const id of [...removals].slice(0, config.despawnsPerUpdate)) {
      if (removeMember(id)) despawned += 1;
    }

    spawnCooldown = Math.max(0, spawnCooldown - delta);
    if (members.size < target && spawnCooldown === 0) {
      spawnCooldown = config.spawnIntervalSeconds;
      const candidates = collectSpawnCandidates(focus);
      const budget = Math.min(config.spawnsPerUpdate, target - members.size);
      for (let index = 0; index < budget; index += 1) {
        if (!trySpawn(candidates, focus)) break;
        spawned += 1;
      }
    }

    refillSeconds = Math.max(0, refillSeconds - delta);

    snapshots = undefined;
    const byLane = new Map<string, TrafficMember[]>();
    for (const member of members.values()) {
      const key = laneKey(member.edge.id, member.direction, member.lane);
      const bucket = byLane.get(key);
      if (bucket) bucket.push(member);
      else byLane.set(key, [member]);
    }

    for (const id of [...members.keys()].sort()) {
      const member = members.get(id);
      if (!member) continue;
      const laneMembers = byLane.get(laneKey(member.edge.id, member.direction, member.lane)) ?? [];
      controlMember(member, laneMembers, byLane, elapsedSeconds, weatherFactor, delta, obstacles);
    }
    snapshots = undefined;

    return report(spawned, despawned);
  }

  return {
    get state(): TrafficState {
      snapshots ??= [...members.values()].sort(byId).map(snapshot);
      return {
        vehicles: snapshots,
        activeCount: snapshots.length,
        targetCount: currentTarget(),
        density: currentDensity(),
        timeOfDay: clock.state.timeOfDay,
      };
    },
    update,
    dispatchPolice,
    setPoliceOrder(id, order) {
      const member = members.get(id);
      if (member?.type === "police") member.policeOrder = order;
      snapshots = undefined;
    },
    releasePolice(id) {
      const member = members.get(id);
      if (!member || member.type !== "police") return;
      member.policeOrder = undefined;
      member.manual = false;
      snapshots = undefined;
    },
    hasPoliceOrder: (id) => members.get(id)?.policeOrder !== undefined,
    refreshSignals() {
      signalPlan = buildSignalPlan(graph, config.signalTiming);
    },
    aspect(activeLightId) {
      return signalAspect(signalPlan, activeLightId, clock.state.elapsedSeconds);
    },
    spawn(request: TrafficSpawnRequest): string | undefined {
      if (disposed) return undefined;
      const edge = graph.edges.get(request.edgeId);
      if (!edge) return undefined;
      const requested = request.direction ?? allowedDirections(edge)[0];
      if (!requested) return undefined;
      if (!allowedDirections(edge).includes(requested)) return undefined;
      return createMember(
        edge,
        requested,
        request.lane ?? 0,
        request.distanceM ?? 0,
        request.type ?? "hatchback",
        true,
      );
    },
    startle(at, radiusM) {
      let count = 0;
      for (const member of members.values()) {
        if (member.type === "police" || xzDistance(member.vehicle.state.position, at) > radiusM)
          continue;
        member.alarmSeconds = ALARM_SECONDS;
        count++;
      }
      return count;
    },
    alarm(id) {
      const member = members.get(id);
      if (!member || member.type === "police") return false;
      member.alarmSeconds = ALARM_SECONDS;
      return true;
    },
    remove(id: string): boolean {
      if (disposed) return false;
      return removeMember(id);
    },
    release(id: string): boolean {
      snapshots = undefined;
      return !disposed && members.delete(id);
    },
    setDensityMultiplier(multiplier: number): void {
      densityMultiplier = clamp(Number.isFinite(multiplier) ? multiplier : 1, 0, 2);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const id of [...members.keys()]) removeMember(id);
    },
  };
}

function distanceToPolyline(points: readonly Vec2[], target: Vec2): number {
  let best = Infinity;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lengthSq = vx * vx + vz * vz;
    const t =
      lengthSq > 0
        ? Math.min(1, Math.max(0, ((target.x - a.x) * vx + (target.z - a.z) * vz) / lengthSq))
        : 0;
    best = Math.min(best, Math.hypot(target.x - (a.x + vx * t), target.z - (a.z + vz * t)));
  }
  return best;
}
