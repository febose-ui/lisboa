import type {
  RoadEdge,
  RoadGraph,
  RoadNode,
  Vec2,
  Vec3,
  Vehicle,
  VehicleState,
  VehicleType,
} from "../../contracts";
import {
  createLanePath,
  laneCountFor,
  laneDistanceSq,
  laneKey,
  projectOnLaneInto,
  sampleLane,
  sampleLaneInto,
  type LanePath,
} from "./lane";
import { canTurn } from "./dead-ends";
import {
  TRAFFIC_TYPE_MIX,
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
  type SignalAspect,
  type SignalPlan,
} from "./signals";
import {
  DEFAULT_TRAFFIC_CONFIG,
  type TrafficConfig,
  type TrafficDirection,
  type TrafficObstacle,
  type TrafficSpawnRequest,
  type TrafficState,
  type TrafficSystem,
  type TrafficSystemOptions,
  type TrafficUpdateReport,
  type TrafficVehicleSnapshot,
  type TrafficWaitReason,
} from "./types";

/** Deterministic PRNG (mulberry32). Exported so tests can reproduce a run exactly. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t ^ (t >>> 61));
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

interface NextLane {
  readonly edge: RoadEdge;
  readonly direction: TrafficDirection;
  readonly lane: number;
  readonly path: LanePath;
}

/** Streets a full-length bus cannot turn into. */
const NARROW = new Set(["residential", "living_street", "service", "unclassified"]);
/** A blocked car backs out for this long, then tries again. */
const REVERSE_SECONDS = 1.5;
const RETRY_SECONDS = 3;
/** How far ahead a car knows its route, in metres. */
const ROUTE_REACH_M = 45;
/** After waiting this long for someone who stays put, a car creeps on. */
const PATIENCE_SECONDS = 6;
const CREEP_MPS = 2.4;
/** After waiting this long for a transit vehicle that stays put, a car creeps on. */
const TRANSIT_PATIENCE_SECONDS = 12;
/** How far ahead a car looks for transit vehicles on its route. */
const TRANSIT_REACH_M = 42;
/** Lateral room beyond a transit vehicle's radius for it to count as in the way. */
const TRANSIT_ASIDE_M = 0.9;
/** How far ahead a car checks for people on foot. */
const PERSON_REACH_M = 36;
/** People this close outside the lane edge may be stepping in: slow down, do not stop. */
const PERSON_CAUTION_ASIDE_M = 1.9;
/** Fastest a car passes someone at the edge of the carriageway. */
const PERSON_CAUTION_MPS = 3.5;
/** Amber means stop unless that would take harder braking than this. */
const AMBER_DECEL_MPS2 = 4;
/** Where two routes come closer than this, only one car may pass at a time. */
const CONFLICT_M = 2.2;
/** Spacing of the points used to compare routes, in metres. */
const CONFLICT_STEP_M = 2;
const CONFLICT_REACH_M = 30;
/** How often a car looks for cross traffic. */
const YIELD_SECONDS = 0.1;
/** After giving way this long to a car that is waiting too, a car goes anyway. */
const YIELD_PATIENCE_SECONDS = 5;
/** Lanes closer to the centreline than this cannot pass each other. */
const PASSING_OFFSET_M = 1.25;
/** A jump of the focus this large is a teleport: refill the streets at once. */
const TELEPORT_M = 60;
const REFILL_SECONDS = 0.6;
/** With nowhere hidden left, cars may appear at least this far away. */
const FAR_SPAWN_M = 180;
const FAR_SPAWN_LIMIT_M = 230;
/** Beyond this a car is dropped even if the player could make it out. */
const LOST_M = 420;
/** Buses need lanes at least this wide to meet oncoming traffic. */
const BUS_LANE_M = 2.8;

interface TrafficMember {
  readonly id: string;
  readonly type: VehicleType;
  readonly vehicle: Vehicle;
  /** The vehicle's state at the start of this update; reading it is not free. */
  now: VehicleState;
  edge: RoadEdge;
  direction: TrafficDirection;
  lane: number;
  /** Cached `laneKey(edge.id, direction, lane)` for per-frame grouping. */
  key: string;
  path: LanePath;
  distanceM: number;
  exitNodeId: string;
  targetSpeedMps: number;
  waitReason: TrafficWaitReason;
  stuckSeconds: number;
  /** Where this car goes after its path, chosen before it gets there. */
  readonly route: NextLane[];
  /** Time spent stopped for people on foot; past the limit the car creeps. */
  personSeconds: number;
  /** Time spent stopped for a tram or other transit vehicle; past the limit the car creeps. */
  transitSeconds: number;
  reverseSeconds: number;
  reverseAtSeconds: number;
  /** Room before the crossing where this car has to give way, if any. */
  yieldM: number | undefined;
  yieldCheckSeconds: number;
  yieldSeconds: number;
  /** Explicit spawns are not recycled by the density target; they are still bounded by focus. */
  readonly manual: boolean;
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

function directionFromNode(edge: RoadEdge, nodeId: string): TrafficDirection | undefined {
  if (edge.from === nodeId && edge.oneway !== "reverse") return "forward";
  if (edge.to === nodeId && edge.oneway !== "forward") return "reverse";
  return undefined;
}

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
  const signalPlan: SignalPlan = buildSignalPlan(graph, config.signalTiming);
  const members = new Map<string, TrafficMember>();
  let idCounter = 0;
  let densityMultiplier = 1;
  let disposed = false;
  let lastFocus: Vec2 | undefined;
  /** Members sorted by id, rebuilt only when the population changes. */
  let orderedMembers: TrafficMember[] = [];
  let orderedDirty = false;
  /** Snapshots for `state`, rebuilt once per update instead of on every read. */
  let stateCache: TrafficVehicleSnapshot[] | undefined;
  /** Spawn candidates depend on the focus and graph, not on every tick. */
  let spawnCache:
    | {
        readonly x: number;
        readonly z: number;
        readonly elapsed: number;
        readonly edges: number;
        readonly nodes: number;
        readonly candidates: SpawnCandidate[];
      }
    | undefined;
  const routePool = new Map<string, MutableVec3[]>();

  function ordered(): TrafficMember[] {
    if (orderedDirty) {
      orderedMembers = [...members.values()].sort(byId);
      orderedDirty = false;
    }
    return orderedMembers;
  }

  function invalidate(): void {
    orderedDirty = true;
    stateCache = undefined;
  }
  /** Time left in which cars may appear in plain view, as after a teleport. */
  let refillSeconds = REFILL_SECONDS;
  const seen = (position: Vec3) => refillSeconds <= 0 && options.visible?.(position) === true;

  const laneWidth = (edge: RoadEdge) =>
    Math.min(config.laneWidthM, options.laneWidth?.(edge) ?? config.laneWidthM);

  function nextVehicleId(): string {
    for (;;) {
      const id = `${idPrefix}-${idCounter}`;
      idCounter += 1;
      if (!vehicles.get(id)) return id;
    }
  }

  const sampleScratch = { position: { x: 0, y: 0, z: 0 }, heading: 0 };
  const projectionScratch = { distanceM: 0, lateralM: 0 };
  const nextProjectionScratch = { distanceM: 0, lateralM: 0 };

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
    if (!isDrivableRoad(edge.class)) return undefined;
    if (!allowedDirections(edge).includes(direction)) return undefined;
    const mapped = directionalLanes(edge);
    const laneCount = laneCountFor(edge, direction, mapped);
    if (laneCount <= 0) return undefined;
    const laneIndex = clamp(Math.floor(lane), 0, laneCount - 1);
    const path = createLanePath(edge, direction, laneIndex, laneWidth(edge), mapped);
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
      now: vehicle.state,
      edge,
      direction,
      lane: laneIndex,
      key: laneKey(edge.id, direction, laneIndex),
      path,
      distanceM: distance,
      exitNodeId: direction === "forward" ? edge.to : edge.from,
      targetSpeedMps: 0,
      waitReason: "none",
      stuckSeconds: 0,
      route: [],
      personSeconds: 0,
      transitSeconds: 0,
      reverseSeconds: 0,
      reverseAtSeconds: RETRY_SECONDS,
      yieldM: undefined,
      yieldCheckSeconds: (idCounter % 6) * (YIELD_SECONDS / 6),
      yieldSeconds: 0,
      manual,
    };
    members.set(id, member);
    invalidate();
    return id;
  }

  function removeMember(id: string): boolean {
    const member = members.get(id);
    if (!member) return false;
    members.delete(id);
    routePool.delete(id);
    vehicles.despawn(id);
    invalidate();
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
  function weightCandidates(candidates: readonly RoadEdge[], current: RoadEdge): RoadEdge[] {
    const ordered = [...candidates].sort(byId);
    const result: RoadEdge[] = [];
    for (const edge of ordered) {
      let weight = 1;
      if (edge.class === "primary" || edge.class === "secondary") weight = 3;
      else if (edge.class === "tertiary" || edge.class === "trunk") weight = 2;
      if (edge.class === current.class) weight += 1;
      for (let copy = 0; copy < weight; copy += 1) result.push(edge);
    }
    return result;
  }

  function chooseNextEdge(
    type: VehicleType,
    current: RoadEdge,
    nodeId: string,
    headingOut: number,
  ): { edge: RoadEdge; direction: TrafficDirection } | undefined {
    let candidates = graph.outgoing(nodeId).filter((edge) => isDrivableRoad(edge.class));
    if (candidates.length === 0) return undefined;
    const withoutUturn = candidates.filter((edge) => edge.id !== current.id);
    if (withoutUturn.length > 0) candidates = withoutUturn;
    const sameLayer = candidates.filter((edge) => edge.layer === current.layer);
    if (sameLayer.length > 0) candidates = sameLayer;

    const passable = candidates.filter((edge) => {
      const direction = directionFromNode(edge, nodeId);
      return (
        direction !== undefined &&
        !againstNarrow(edge, direction) &&
        !options.avoid?.(edge, direction) &&
        canTurn(headingOut, headingInto(edge, direction))
      );
    });
    if (passable.length > 0) candidates = passable;

    if (type === "bus") {
      const wide = candidates.filter((edge) => fitsBus(edge));
      if (wide.length > 0) candidates = wide;
    }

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

    const weighted = weightCandidates(candidates, current);
    const pick = weighted[Math.min(weighted.length - 1, Math.floor(random() * weighted.length))];
    if (!pick) return undefined;
    const direction = directionFromNode(pick, nodeId);
    if (!direction) return undefined;
    return { edge: pick, direction };
  }

  function headingInto(edge: RoadEdge, direction: TrafficDirection): number {
    const forward = direction === "forward";
    const from = edge.points.at(forward ? 0 : -1)!;
    const to = edge.points.at(forward ? 1 : -2)!;
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
  }

  function fitsBus(edge: RoadEdge): boolean {
    return !NARROW.has(edge.class) && (edge.oneway !== "both" || laneWidth(edge) >= BUS_LANE_M);
  }

  /**
   * Two cars cannot pass in a street this narrow, so traffic treats it as
   * one-way and only drives against that when there is nowhere else to go.
   */
  function againstNarrow(edge: RoadEdge, direction: TrafficDirection): boolean {
    return (
      edge.oneway === "both" && direction === "reverse" && laneWidth(edge) / 2 < PASSING_OFFSET_M
    );
  }

  /** Extends the route until it covers `reachM` ahead of the car. */
  function planRoute(member: TrafficMember, reachM: number): void {
    const { route } = member;
    let covered = member.path.lengthM - member.distanceM;
    for (const lane of route) covered += lane.path.lengthM;
    while (covered < reachM && route.length < 16) {
      const last = route.at(-1) ?? member;
      const exit = last.direction === "forward" ? last.edge.to : last.edge.from;
      const next = chooseNextEdge(
        member.type,
        last.edge,
        exit,
        sampleLane(last.path, Infinity).heading,
      );
      if (!next) return;
      const mapped = directionalLanes(next.edge);
      const laneCount = laneCountFor(next.edge, next.direction, mapped);
      const lane = laneCount > 0 ? Math.floor(random() * laneCount) : 0;
      const path = createLanePath(next.edge, next.direction, lane, laneWidth(next.edge), mapped);
      route.push({ ...next, lane, path });
      covered += path.lengthM;
    }
  }

  function advanceMember(member: TrafficMember): void {
    const leftover = Math.max(0, member.distanceM - member.path.lengthM);
    if (member.route.length === 0) planRoute(member, leftover + 1);
    const next = member.route.shift();
    if (!next) {
      removeMember(member.id);
      return;
    }
    member.edge = next.edge;
    member.direction = next.direction;
    member.lane = next.lane;
    member.key = laneKey(next.edge.id, next.direction, next.lane);
    member.path = next.path;
    member.exitNodeId = next.direction === "forward" ? next.edge.to : next.edge.from;
    member.distanceM = clamp(leftover, 0, Math.max(0, member.path.lengthM - 0.01));
  }

  /** Point on the route `aheadM` in front of the car, in shared scratch storage. */
  function sampleRoute(member: TrafficMember, aheadM: number) {
    let distance = member.distanceM + aheadM;
    let path = member.path;
    for (const lane of member.route) {
      if (distance <= path.lengthM) break;
      distance -= path.lengthM;
      path = lane.path;
    }
    return sampleLaneInto(
      path,
      clamp(distance, 0, Math.max(0, path.lengthM - 0.05)),
      sampleScratch,
    );
  }

  /**
   * How far along the car's own route something is, or undefined when it is
   * further than `asideM` from the lane, behind the car or out of reach.
   */
  function aheadOnRoute(
    member: TrafficMember,
    position: Vec3,
    asideM: number,
    reachM: number,
  ): number | undefined {
    const from = member.now.position;
    const dx = from.x - position.x;
    const dz = from.z - position.z;
    if (dx * dx + dz * dz > reachM * reachM || Math.abs(from.y - position.y) > 3.5)
      return undefined;
    const asideSq = asideM * asideM;
    let start = -member.distanceM;
    let path = member.path;
    for (let index = 0; start < reachM; index += 1) {
      const { distanceM } = projectOnLaneInto(path, position, projectionScratch);
      const ahead = start + distanceM;
      if (
        ahead > 0 &&
        ahead < reachM &&
        laneDistanceSq(path, distanceM, position.x, position.z) <= asideSq
      )
        return ahead;
      const lane = member.route[index];
      if (!lane) return undefined;
      start += path.lengthM;
      path = lane.path;
    }
    return undefined;
  }

  /** Points along a car's route, as far ahead as it needs to stop. */
  function routePoints(member: TrafficMember): MutableVec3[] {
    const { speedMps } = member.now;
    const stopping = (speedMps * speedMps) / (2 * config.followDecelMps2);
    const reach = Math.min(CONFLICT_REACH_M, 12 + stopping);
    const points = routePool.get(member.id) ?? [];
    let count = 0;
    for (let ahead = 0; ahead <= reach; ahead += CONFLICT_STEP_M) {
      const sample = sampleRoute(member, ahead).position;
      const point = points[count];
      if (point) {
        point.x = sample.x;
        point.y = sample.y;
        point.z = sample.z;
      } else points.push({ x: sample.x, y: sample.y, z: sample.z });
      count += 1;
    }
    points.length = count;
    routePool.set(member.id, points);
    return points;
  }

  function onRoute(points: readonly Vec3[], position: Vec3): boolean {
    for (let index = 1; index < points.length; index += 1)
      if (pointSegmentDistanceSq(position, points[index - 1]!, points[index]!) < 1.6 ** 2)
        return true;
    return false;
  }

  /**
   * Room left before a crossing that another car reaches first. Both cars
   * compare the same pair of points, so exactly one of them gives way.
   */
  function crossTraffic(
    member: TrafficMember,
    routes: Map<string, ReturnType<typeof routePoints>>,
  ): number | undefined {
    const { position } = member.now;
    const half = vehicleProfile(member.type).lengthM / 2;
    let room: number | undefined;
    for (const other of members.values()) {
      if (other === member) continue;
      const theirs = other.now;
      const apart = xzDistance(theirs.position, position);
      if (apart > CONFLICT_REACH_M * 2 || Math.abs(theirs.position.y - position.y) > 3.5) continue;
      const otherHalf = vehicleProfile(other.type).lengthM / 2;
      const mine = routePointsFor(member, routes);
      const otherPoints = routePointsFor(other, routes);
      if (apart > (mine.length + otherPoints.length) * CONFLICT_STEP_M) continue;
      // One already on the other's route is followed, or waited for, instead.
      if (onRoute(mine, theirs.position) || onRoute(otherPoints, position)) continue;
      let conflict: { mine: number; theirs: number } | undefined;
      for (let i = 0; i < mine.length && !conflict; i += 1) {
        for (let j = 0; j < otherPoints.length; j += 1) {
          const a = mine[i]!;
          const b = otherPoints[j]!;
          if (Math.abs(a.x - b.x) > CONFLICT_M) continue;
          const cdx = a.x - b.x;
          const cdz = a.z - b.z;
          if (cdx * cdx + cdz * cdz > CONFLICT_M * CONFLICT_M) continue;
          conflict = { mine: i * CONFLICT_STEP_M - half, theirs: j * CONFLICT_STEP_M - otherHalf };
          break;
        }
      }
      if (!conflict) continue;
      // Someone behind who points at our tail has to wait for us.
      if (conflict.mine <= 0.5 && conflict.theirs > 0.5) continue;
      const first =
        conflict.theirs <= 0.5 && conflict.mine > 0.5
          ? false
          : Math.abs(conflict.mine - conflict.theirs) > 0.5
            ? conflict.mine < conflict.theirs
            : member.id < other.id;
      if (first) continue;
      const waitsToo = theirs.speedMps < 0.3 && Math.abs(member.now.speedMps) < 0.3;
      if (member.yieldSeconds > YIELD_PATIENCE_SECONDS && waitsToo && conflict.theirs > 0.5)
        continue;
      const free = conflict.mine - 1.5;
      if (room === undefined || free < room) room = free;
    }
    return room;
  }

  function routePointsFor(
    member: TrafficMember,
    routes: Map<string, ReturnType<typeof routePoints>>,
  ): MutableVec3[] {
    let points = routes.get(member.id);
    if (!points) {
      points = routePoints(member);
      routes.set(member.id, points);
    }
    return points;
  }

  /** The nearest live signal ahead that this car has not driven past. */
  function signalAhead(
    member: TrafficMember,
    halfLengthM: number,
  ): { readonly aspect: SignalAspect; readonly roomM: number } | undefined {
    if (!options.signalAt) return undefined;
    let end = member.path.lengthM - member.distanceM;
    let lane: Pick<NextLane, "edge" | "direction"> = member;
    for (let index = 0; ; index += 1) {
      const signal = options.signalAt(lane.edge, lane.direction);
      const roomM = signal ? end - signal.setbackM - halfLengthM - 0.8 : 0;
      if (signal && roomM > -1.8) return { aspect: signal.aspect, roomM };
      const next = member.route[index];
      if (!next || end > ROUTE_REACH_M) return undefined;
      end += next.path.lengthM;
      lane = next;
    }
  }

  function spawnCandidates(focus: Vec2, elapsedSeconds: number): SpawnCandidate[] {
    const edges = graph.edges.size;
    const nodes = graph.nodes.size;
    const cached = spawnCache;
    if (
      cached &&
      Math.abs(cached.x - focus.x) <= 8 &&
      Math.abs(cached.z - focus.z) <= 8 &&
      elapsedSeconds - cached.elapsed < 1 &&
      cached.edges === edges &&
      cached.nodes === nodes
    )
      return cached.candidates;
    const candidates = collectSpawnCandidates(focus);
    spawnCache = { x: focus.x, z: focus.z, elapsed: elapsedSeconds, edges, nodes, candidates };
    return candidates;
  }

  function collectSpawnCandidates(focus: Vec2): SpawnCandidate[] {
    const radius = options.visible ? FAR_SPAWN_LIMIT_M : config.spawnRadiusM;
    const seedNode = graph.nearestNode(focus, radius + 120);
    if (!seedNode) return [];
    const visited = new Set<string>([seedNode.id]);
    const edgeIds = new Map<string, RoadEdge>();
    const queue: RoadNode[] = [seedNode];
    const nodeLimit = 512;
    const incident = new Map<string, RoadEdge[]>();
    for (const edge of graph.edges.values()) {
      if (!isDrivableRoad(edge.class)) continue;
      for (const id of new Set([edge.from, edge.to])) {
        const bucket = incident.get(id);
        if (bucket) bucket.push(edge);
        else incident.set(id, [edge]);
      }
    }
    for (let head = 0; head < queue.length && visited.size < nodeLimit; head += 1) {
      const node = queue[head];
      if (!node) continue;
      for (const edge of incident.get(node.id) ?? []) {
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
      const distance = edgeDistanceToPoint(edge, focus);
      if (distance > radius) continue;
      const reach = Math.max(
        xzDistance(edge.points[0] ?? focus, focus),
        xzDistance(edge.points[edge.points.length - 1] ?? focus, focus),
      );
      if (reach < config.spawnClearanceM) continue;
      const mapped = directionalLanes(edge);
      for (const direction of allowedDirections(edge)) {
        if (againstNarrow(edge, direction) || options.avoid?.(edge, direction)) continue;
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

  function trySpawn(
    candidates: readonly SpawnCandidate[],
    focus: Vec2,
    obstacles: readonly TrafficObstacle[],
  ): boolean {
    if (candidates.length === 0) return false;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate =
        candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
      if (!candidate) return false;
      const path = createLanePath(
        candidate.edge,
        candidate.direction,
        candidate.lane,
        laneWidth(candidate.edge),
        directionalLanes(candidate.edge),
      );
      if (path.lengthM < 1.5) continue;
      const margin = Math.min(6, path.lengthM / 2 - 0.5);
      const distance = margin + random() * (path.lengthM - 2 * margin);
      const sample = sampleLane(path, distance);
      const focusDistance = xzDistance(sample.position, focus);
      const far = attempt >= 6 && options.visible !== undefined;
      if (focusDistance < (far ? FAR_SPAWN_M : config.spawnClearanceM)) continue;
      if (focusDistance > (far ? FAR_SPAWN_LIMIT_M : config.spawnRadiusM)) continue;
      if (!laneClear(candidate, distance)) continue;
      // Streets come in short pieces, so look at every car, not just this lane's.
      let blocked = false;
      for (const other of members.values()) {
        if (xzDistance(other.now.position, sample.position) < config.spawnMinGapM) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const obstacle of obstacles) {
        if (xzDistance(obstacle.position, sample.position) < 7) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      // Never in plain view, except as a speck in the distance.
      if (!far && seen(sample.position)) continue;
      const drawn = TRAFFIC_TYPE_MIX[Math.floor(random() * TRAFFIC_TYPE_MIX.length)] ?? "hatchback";
      const type = drawn === "bus" && !fitsBus(candidate.edge) ? "hatchback" : drawn;
      const id = createMember(
        candidate.edge,
        candidate.direction,
        candidate.lane,
        distance,
        type,
        false,
      );
      if (id) return true;
    }
    return false;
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

  /** Clear road ahead of the bumper before the nearest obstacle in this car's way. */
  function obstacleGap(
    member: TrafficMember,
    obstacles: readonly TrafficObstacle[],
  ): number | undefined {
    const { position, heading } = member.now;
    const { lengthM } = vehicleProfile(member.type);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    let gap: number | undefined;
    for (const obstacle of obstacles) {
      if (obstacle.person || obstacle.transit) continue;
      const dx = obstacle.position.x - position.x;
      const dz = obstacle.position.z - position.z;
      const ahead = -sin * dx - cos * dz;
      const aside = Math.abs(cos * dx - sin * dz);
      // Someone on a bridge overhead is not in the way.
      if (Math.abs(obstacle.position.y - position.y) > 3.5) continue;
      if (ahead < 0 || ahead > 45 || aside > obstacle.radiusM + 1.25) continue;
      const free = ahead - obstacle.radiusM - lengthM / 2;
      if (gap === undefined || free < gap) gap = free;
    }
    return gap;
  }

  function controlMember(
    member: TrafficMember,
    laneMembers: readonly TrafficMember[],
    elapsedSeconds: number,
    weatherFactor: number,
    deltaSeconds: number,
    obstacles: readonly TrafficObstacle[],
    routes: Map<string, ReturnType<typeof routePoints>>,
  ): void {
    const vehicle = member.vehicle;
    const state = member.now;
    if (state.driverId !== null) return;

    const remaining = Math.max(0, member.path.lengthM - member.distanceM);
    const speed = Math.max(0, state.speedMps);
    const cruise = cruiseSpeedMps(member.edge, member.type, weatherFactor);
    const profile = vehicleProfile(member.type);
    let desired = cruise;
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

    // Look as far ahead as it takes to stop.
    const reachM = Math.max(ROUTE_REACH_M, (speed * speed) / (2 * config.followDecelMps2) + 18);
    planRoute(member, reachM);
    let standoff = false;
    // Streets are cut into short pieces, so the car in front is often on the next one.
    for (const other of members.values()) {
      if (other.id === member.id || laneMembers.includes(other)) continue;
      const { position, heading, speedMps } = other.now;
      if (xzDistance(position, state.position) > reachM) continue;
      const turned = wrapAngle(heading - state.heading);
      if (Math.abs(turned) > 1.1) {
        // Across the lane or coming the other way: its whole side is in the way.
        const across = Math.abs(Math.sin(turned));
        const half = vehicleProfile(other.type).lengthM / 2;
        const ahead = aheadOnRoute(member, position, 1.5 + across * (half - 0.8), 20);
        if (ahead === undefined || ahead < 0.5) continue;
        const gap = ahead - half * (1 - across) - 0.9 * across - profile.lengthM / 2;
        limit(stopSpeedMps(Math.max(0, gap - 1), config.followDecelMps2), "obstacle");
        standoff ||= gap < 4 && speed < 0.3 && Math.abs(speedMps) < 0.3;
        continue;
      }
      const ahead = aheadOnRoute(member, position, 1.5, reachM);
      if (ahead === undefined) continue;
      const gap = ahead - 0.5 * (vehicleProfile(other.type).lengthM + profile.lengthM);
      limit(followingSpeedMps(Math.max(0, gap - config.minGapM), config.followDecelMps2), "leader");
      if (gap < 10) limit(Math.max(0, speedMps), "leader");
    }

    const leader = leaderFor(member, laneMembers);
    if (leader) {
      const gap =
        leader.distanceM -
        member.distanceM -
        0.5 * (vehicleProfile(leader.type).lengthM + profile.lengthM);
      if (gap < 50) {
        limit(
          followingSpeedMps(Math.max(0, gap - config.minGapM), config.followDecelMps2),
          "leader",
        );
        if (gap < 10) limit(Math.max(0, leader.now.speedMps), "leader");
      }
    }

    let signalEnd = remaining;
    let signalEdge = member.edge;
    let signalExit = member.exitNodeId;
    for (let index = 0; signalEnd < config.signalLookaheadM; index += 1) {
      const aspect = approachAspect(signalPlan, signalExit, signalEdge.id, elapsedSeconds);
      if (aspect !== "green") {
        if (aspect === "red" || signalEnd > 6) {
          limit(stopSpeedMps(Math.max(0, signalEnd - 1.5), config.followDecelMps2), "signal");
        }
        break;
      }
      const nextLane = member.route[index];
      if (!nextLane) break;
      signalEnd += nextLane.path.lengthM;
      signalEdge = nextLane.edge;
      signalExit = nextLane.direction === "forward" ? nextLane.edge.to : nextLane.edge.from;
    }

    const live = signalAhead(member, profile.lengthM / 2);
    if (live && live.aspect !== "green") {
      const { aspect: shown, roomM } = live;
      if (shown === "red" || roomM > (speed * speed) / (2 * AMBER_DECEL_MPS2))
        limit(stopSpeedMps(Math.max(0, roomM), config.followDecelMps2), "signal");
    }

    if (isRoundaboutNode(signalPlan, member.exitNodeId)) {
      if (remaining < config.roundaboutYieldDistanceM && roundaboutBlocked(member)) {
        limit(stopSpeedMps(Math.max(0, remaining - 1.5), config.followDecelMps2), "roundabout");
      }
    } else if (remaining < config.intersectionClaimDistanceM && intersectionClaimed(member)) {
      limit(stopSpeedMps(Math.max(0, remaining - 2), config.followDecelMps2), "intersection");
    }

    member.yieldCheckSeconds -= deltaSeconds;
    if (member.yieldCheckSeconds <= 0) {
      member.yieldCheckSeconds += YIELD_SECONDS;
      member.yieldM = crossTraffic(member, routes);
    } else if (member.yieldM !== undefined) member.yieldM -= speed * deltaSeconds;
    if (member.yieldM === undefined)
      member.yieldSeconds = Math.max(0, member.yieldSeconds - deltaSeconds);
    else {
      limit(stopSpeedMps(Math.max(0, member.yieldM), config.followDecelMps2), "intersection");
      if (speed < 0.6) member.yieldSeconds += deltaSeconds;
    }

    const clear = obstacleGap(member, obstacles);
    if (clear !== undefined)
      limit(stopSpeedMps(Math.max(0, clear - config.minGapM), config.followDecelMps2), "obstacle");

    let person: number | undefined;
    let cautious: number | undefined;
    const alongside = profile.lengthM / 2 - 0.4;
    const personReachSq = PERSON_REACH_M * PERSON_REACH_M;
    for (const obstacle of obstacles) {
      if (!obstacle.person) continue;
      const pdx = obstacle.position.x - state.position.x;
      const pdz = obstacle.position.z - state.position.z;
      if (pdx * pdx + pdz * pdz > personReachSq) continue;
      const ahead = aheadOnRoute(member, obstacle.position, 1.1 + obstacle.radiusM, PERSON_REACH_M);
      if (ahead !== undefined && ahead >= alongside) {
        const free = ahead - obstacle.radiusM - profile.lengthM / 2;
        if (person === undefined || free < person) person = free;
        continue;
      }
      // Close to the lane edge without being in it yet: slow down in case they step in.
      const near = aheadOnRoute(
        member,
        obstacle.position,
        PERSON_CAUTION_ASIDE_M + obstacle.radiusM,
        PERSON_REACH_M,
      );
      // Beside the car already: driving on is what clears them.
      if (near === undefined || near < alongside) continue;
      const nearFree = near - obstacle.radiusM - profile.lengthM / 2;
      if (cautious === undefined || nearFree < cautious) cautious = nearFree;
    }
    if (person === undefined)
      member.personSeconds = Math.max(0, member.personSeconds - deltaSeconds * 4);
    else {
      if (speed < 0.6 || member.personSeconds > PATIENCE_SECONDS)
        member.personSeconds += deltaSeconds;
      const stop = stopSpeedMps(Math.max(0, person - 1.8), config.followDecelMps2);
      // Someone who stays put gets nudged: a moving car makes people step aside.
      if (member.personSeconds > PATIENCE_SECONDS) limit(Math.max(stop, CREEP_MPS), "person");
      else limit(stop, "person");
    }
    if (cautious !== undefined) {
      const approach = Math.max(
        PERSON_CAUTION_MPS,
        stopSpeedMps(Math.max(0, cautious - 2), config.followDecelMps2 * 0.7),
      );
      limit(approach, "person");
    }

    let transit: number | undefined;
    const transitReachSq = TRANSIT_REACH_M * TRANSIT_REACH_M;
    for (const obstacle of obstacles) {
      if (!obstacle.transit) continue;
      const tdx = obstacle.position.x - state.position.x;
      const tdz = obstacle.position.z - state.position.z;
      if (tdx * tdx + tdz * tdz > transitReachSq) continue;
      const ahead = aheadOnRoute(
        member,
        obstacle.position,
        obstacle.radiusM + TRANSIT_ASIDE_M,
        TRANSIT_REACH_M,
      );
      if (ahead === undefined || ahead < alongside) continue;
      const free = ahead - obstacle.radiusM - profile.lengthM / 2;
      if (transit === undefined || free < transit) transit = free;
    }
    if (transit === undefined)
      member.transitSeconds = Math.max(0, member.transitSeconds - deltaSeconds * 2);
    else {
      if (speed < 0.6 || member.transitSeconds > TRANSIT_PATIENCE_SECONDS)
        member.transitSeconds += deltaSeconds;
      const stop = stopSpeedMps(Math.max(0, transit - config.minGapM - 1), config.followDecelMps2);
      // A tram that stays put gets room to be worked around rather than blocking for ever.
      if (member.transitSeconds > TRANSIT_PATIENCE_SECONDS)
        limit(Math.max(stop, CREEP_MPS), "transit");
      else limit(stop, "transit");
    }

    // Look round the corner: slow for the turn and steer into it.
    const next = remaining < ROUTE_REACH_M ? member.route[0] : undefined;
    if (next) {
      const nextHeading = sampleLaneInto(next.path, 0, sampleScratch).heading;
      const turn = Math.abs(
        wrapAngle(nextHeading - sampleLaneInto(member.path, Infinity, sampleScratch).heading),
      );
      const corner = Math.max(profile.lengthM > 7 ? 2.6 : 3.4, 15 - turn * 9);
      if (turn > 0.35)
        desired = Math.min(
          desired,
          Math.sqrt(corner * corner + 2 * config.followDecelMps2 * Math.max(0, remaining - 3)),
        );
    }

    member.targetSpeedMps = desired;
    member.waitReason = reason !== "none" && desired < cruise - 0.15 ? reason : "none";

    const lookahead = Math.min(18, config.lookaheadBaseM + speed * config.lookaheadPerSpeed);
    const target = sampleRoute(member, lookahead);
    const desiredHeading = Math.atan2(
      -(target.position.x - state.position.x),
      -(target.position.z - state.position.z),
    );
    const steering = clamp(-wrapAngle(desiredHeading - state.heading) * config.steerGain, -1, 1);
    let throttle = 0;
    let brake = 0;
    if (desired > speed + 0.1) throttle = Math.min(1, (desired - speed) * config.throttleGain);
    else if (desired < speed - 0.1) brake = Math.min(1, (speed - desired) * config.brakeGain);
    // Hold the car, brake lights on, while it waits.
    if (desired < 0.05) brake = Math.max(brake, 0.35);

    if (member.reverseSeconds > 0) {
      member.reverseSeconds -= deltaSeconds;
      const room = [...members.values()].every(
        (other) => other.id === member.id || xzDistance(other.now.position, state.position) > 9,
      );
      vehicle.setInputs({
        // Back up at walking pace, whatever the engine can do.
        throttle: room && state.speedMps > -1.6 ? -0.7 : 0,
        steering: -steering,
        brake: room ? 0 : 0.35,
        handbrake: false,
        horn: false,
      });
    } else vehicle.setInputs({ throttle, steering, brake, handbrake: false, horn: false });
    vehicle.step(deltaSeconds);
    const postState = vehicle.state;

    const projection = projectOnLaneInto(member.path, postState.position, projectionScratch);
    member.distanceM = Math.max(
      member.distanceM,
      Math.min(member.path.lengthM, projection.distanceM),
    );
    // A car that cuts the corner joins its next street before the old one ends.
    const joined =
      next && member.path.lengthM - member.distanceM < 9
        ? projectOnLaneInto(next.path, postState.position, nextProjectionScratch)
        : undefined;
    if (
      next &&
      joined &&
      joined.distanceM > 0.5 &&
      xzDistance(
        sampleLaneInto(next.path, joined.distanceM, sampleScratch).position,
        postState.position,
      ) <
        xzDistance(
          sampleLaneInto(member.path, projection.distanceM, sampleScratch).position,
          postState.position,
        )
    ) {
      advanceMember(member);
      member.distanceM = joined.distanceM;
    } else if (member.distanceM >= member.path.lengthM - 0.2) advanceMember(member);

    const actualSpeed = Math.abs(postState.speedMps);
    // Creeping against a kerb counts as stuck, and so does backing off it.
    if (member.reverseSeconds > 0 || standoff || (desired > 1 && actualSpeed < 0.6)) {
      member.stuckSeconds += deltaSeconds;
      // Of two cars facing each other, one backs up.
      const backsUp = !standoff || Number(member.id.split("-").at(-1)) % 2 === 1;
      if (backsUp && member.reverseSeconds <= 0 && member.stuckSeconds > member.reverseAtSeconds) {
        member.reverseSeconds = REVERSE_SECONDS;
        member.reverseAtSeconds = member.stuckSeconds + REVERSE_SECONDS + RETRY_SECONDS;
      }
    } else if (snapshotReason(member) === "obstacle" && actualSpeed < 0.3) {
      // Behind a car somebody left in the road. It is taken away once out of sight.
      member.stuckSeconds += deltaSeconds;
    } else if (desired <= 1 || actualSpeed > 2) {
      member.stuckSeconds = 0;
      member.reverseAtSeconds = RETRY_SECONDS;
    }
  }

  function snapshotReason(member: TrafficMember): TrafficWaitReason {
    return member.waitReason;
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

  function update(deltaSeconds: number, focus: Vec2): TrafficUpdateReport {
    if (disposed || !(deltaSeconds > 0) || !Number.isFinite(deltaSeconds)) {
      return report(0, 0);
    }
    const delta = Math.min(deltaSeconds, 0.25);
    const elapsedSeconds = clock.state.elapsedSeconds;
    const weatherFactor = weatherSpeedFactor(clock.state.weather);
    const target = currentTarget();
    let despawned = 0;
    let spawned = 0;

    const obstacles = options.obstacles?.() ?? [];
    if (lastFocus && xzDistance(lastFocus, focus) > TELEPORT_M) refillSeconds = REFILL_SECONDS;
    lastFocus = { x: focus.x, z: focus.z };

    for (const member of members.values()) member.now = member.vehicle.state;
    const sorted = ordered();
    const removals = new Set<string>();
    for (const member of sorted) {
      if (member.now.driverId !== null) continue;
      const away = xzDistance(member.now.position, focus);
      if (away > config.despawnRadiusM && (away > LOST_M || !seen(member.now.position))) {
        removals.add(member.id);
      }
    }
    if (members.size - removals.size > target) {
      const surplus = sorted
        .filter(
          (member) =>
            !member.manual &&
            !removals.has(member.id) &&
            member.now.driverId === null &&
            !seen(member.now.position),
        )
        .sort((a, b) => {
          const distance = xzDistance(b.now.position, focus) - xzDistance(a.now.position, focus);
          return distance !== 0 ? distance : byId(a, b);
        });
      let excess = members.size - removals.size - target;
      for (const member of surplus) {
        if (excess <= 0) break;
        removals.add(member.id);
        excess -= 1;
      }
    }
    for (const member of sorted) {
      if (member.stuckSeconds > config.stuckSeconds && !seen(member.now.position))
        removals.add(member.id);
    }
    for (const id of [...removals].slice(0, config.despawnsPerUpdate)) {
      if (removeMember(id)) despawned += 1;
    }

    if (members.size < target) {
      const candidates = spawnCandidates(focus, elapsedSeconds);
      const budget = Math.min(config.spawnsPerUpdate, target - members.size);
      for (let index = 0; index < budget; index += 1) {
        if (!trySpawn(candidates, focus, obstacles)) break;
        spawned += 1;
      }
    }
    refillSeconds = Math.max(0, refillSeconds - delta);

    const byLane = new Map<string, TrafficMember[]>();
    for (const member of members.values()) {
      const key = member.key;
      const bucket = byLane.get(key);
      if (bucket) bucket.push(member);
      else byLane.set(key, [member]);
    }

    const routes = new Map<string, ReturnType<typeof routePoints>>();
    for (const member of ordered()) {
      const laneMembers = byLane.get(member.key) ?? [];
      controlMember(member, laneMembers, elapsedSeconds, weatherFactor, delta, obstacles, routes);
    }
    stateCache = undefined;

    return report(spawned, despawned);
  }

  return {
    get state(): TrafficState {
      if (!stateCache) stateCache = ordered().map(snapshot);
      return {
        vehicles: stateCache,
        activeCount: stateCache.length,
        targetCount: currentTarget(),
        density: currentDensity(),
        timeOfDay: clock.state.timeOfDay,
      };
    },
    update,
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
    remove(id: string): boolean {
      if (disposed) return false;
      return removeMember(id);
    },
    release(id: string): boolean {
      if (disposed || !members.delete(id)) return false;
      routePool.delete(id);
      invalidate();
      return true;
    },
    setDensityMultiplier(multiplier: number): void {
      densityMultiplier = clamp(Number.isFinite(multiplier) ? multiplier : 1, 0, 2);
      stateCache = undefined;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const id of [...members.keys()]) removeMember(id);
    },
  };
}
