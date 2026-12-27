import type { RoadEdge, RoadGraph, VehicleType } from "../../contracts";
import { SHARPEST_TURN, arcKey, surveyNetwork, type TrafficNetwork } from "./dead-ends";
import { createLanePath, laneCountFor, sampleLane, type LanePath } from "./lane";
import { isDrivableRoad, TRAFFIC_HALF_WIDTH_M, vehicleProfile, wrapAngle } from "./model";
import type { TrafficDirection, TrafficSystemOptions } from "./types";

const HORIZON = 10;
const MAX_BUS_GRADE = 0.14;
const MAX_STEP_M = 0.32;
const MIN_CLEARANCE_M = 0.65;

interface Passage {
  readonly lanes: LanePath[];
  readonly entry: number;
  readonly exit: number;
  readonly node: string;
  /** Only a U-turn lies this way, however long it takes to get there. */
  readonly dead: boolean;
  readonly any: Reach;
  /** The same over streets that are not dead ends. */
  readonly through: Reach;
}

interface Reach {
  reachable: number;
  blocked: number;
}

function busGrade(edge: RoadEdge) {
  for (let i = 1; i < edge.points.length; i++) {
    const a = edge.points[i - 1]!;
    const b = edge.points[i]!;
    if (Math.abs(b.y - a.y) > MAX_BUS_GRADE * Math.max(1, Math.hypot(b.x - a.x, b.z - a.z)))
      return false;
  }
  return true;
}

export function createThroughRoutes(
  graph: RoadGraph,
  laneWidth: number,
  directionalLanes: TrafficSystemOptions["directionalLanes"],
  laneOpen: NonNullable<TrafficSystemOptions["laneOpen"]>,
  height?: TrafficSystemOptions["laneHeight"],
  openEnd?: TrafficSystemOptions["openEnd"],
) {
  let network: TrafficNetwork | undefined;
  const cache = new Map<string, Passage>();
  const surfaces = new Map<string, boolean>();
  let edges = graph.edges;

  function supported(path: LanePath) {
    if (!height) return true;
    const key = `${path.edgeId}:${path.direction}:${path.lane}`;
    const known = surfaces.get(key);
    if (known !== undefined) return known;
    const run = Math.min(path.lengthM, 5);
    for (const start of path.lengthM <= 5 ? [0] : [0, path.lengthM - run]) {
      let last: number | undefined;
      for (let i = 0; i <= Math.ceil(run); i++) {
        const { x, z } = sampleLane(path, start + i).position;
        const y = height(x, z);
        if (last !== undefined && y !== undefined && Math.abs(y - last) > MAX_STEP_M) {
          surfaces.set(key, false);
          return false;
        }
        last = y;
      }
    }
    surfaces.set(key, true);
    return true;
  }

  function passage(edge: RoadEdge, direction: TrafficDirection, type: VehicleType): Passage {
    if (edges !== graph.edges) {
      cache.clear();
      surfaces.clear();
      edges = graph.edges;
      network = undefined;
    }
    network ??= surveyNetwork(graph, openEnd);
    const key = `${edge.id}:${direction}:${type}`;
    const known = cache.get(key);
    if (known) return known;
    const mapped = directionalLanes?.(edge);
    const count = laneCountFor(edge, direction, mapped);
    const lanes: LanePath[] = [];
    if (!network.closed.has(arcKey(edge, direction)) && (type !== "bus" || busGrade(edge))) {
      for (let lane = 0; lane < count; lane++) {
        const path = createLanePath(edge, direction, lane, laneWidth, mapped);
        const clearance = Math.max(MIN_CLEARANCE_M, TRAFFIC_HALF_WIDTH_M[type] + 0.12);
        if (path.lengthM > 0.01 && laneOpen(path.points, clearance) && supported(path))
          lanes.push(path);
      }
    }
    const first = lanes[0];
    const result = {
      lanes,
      entry: first ? sampleLane(first, 0).heading : 0,
      exit: first ? sampleLane(first, first.lengthM).heading : 0,
      node: direction === "forward" ? edge.to : edge.from,
      dead: network.dead.has(arcKey(edge, direction)),
      any: { reachable: 0, blocked: first ? Infinity : 0 },
      through: { reachable: 0, blocked: first ? Infinity : 0 },
    };
    cache.set(key, result);
    return result;
  }

  function canTurn(heading: number, next: Passage, type: VehicleType) {
    return Math.abs(wrapAngle(next.entry - heading)) < (type === "bus" ? 0.95 : SHARPEST_TURN);
  }

  function continues(
    road: Passage,
    type: VehicleType,
    depth: number,
    way: "any" | "through",
  ): boolean {
    const reach = road[way];
    if (depth >= reach.blocked || (way === "through" && road.dead)) return false;
    if (depth <= reach.reachable) return true;
    for (const edge of graph.outgoing(road.node)) {
      if (!isDrivableRoad(edge.class) || edge.id === road.lanes[0]?.edgeId) continue;
      const next = passage(edge, edge.from === road.node ? "forward" : "reverse", type);
      if (canTurn(road.exit, next, type) && continues(next, type, depth - 1, way)) {
        reach.reachable = depth;
        return true;
      }
    }
    reach.blocked = depth;
    return false;
  }

  function keepLane(road: Passage, from: LanePath, heading: number, type: VehicleType) {
    const lane = from.lane;
    const preferred = road.lanes.reduce((a, b) =>
      Math.abs(a.lane - lane) <= Math.abs(b.lane - lane) ? a : b,
    );
    let link = road;
    let distance = preferred.lengthM;
    while (distance < 12 && road.lanes.length > 1) {
      const exits = graph
        .outgoing(link.node)
        .filter((edge) => edge.id !== link.lanes[0]?.edgeId && isDrivableRoad(edge.class));
      const edge = exits[0];
      if (!edge || exits.length > 1) break;
      const next = passage(edge, edge.from === link.node ? "forward" : "reverse", type);
      const first = next.lanes[0];
      if (
        !first ||
        first.laneCount !== preferred.laneCount ||
        Math.abs(wrapAngle(next.entry - link.exit)) > 0.5
      )
        break;
      if (!next.lanes.some((path) => path.lane === preferred.lane)) {
        return (
          road.lanes.find((path) => next.lanes.some((other) => path.lane === other.lane)) ??
          preferred
        );
      }
      distance += first.lengthM;
      link = next;
    }
    const reach = vehicleProfile(type).lengthM;
    if (
      road.lanes.length > 1 &&
      Math.abs(wrapAngle(heading - road.entry)) > 0.7 &&
      preferred.lengthM >= reach &&
      from.lengthM >= reach
    ) {
      const start = sampleLane(from, from.lengthM - reach).position;
      const clears = (path: LanePath) =>
        laneOpen([start, sampleLane(path, reach).position], TRAFFIC_HALF_WIDTH_M[type] + 0.12);
      if (!clears(preferred)) {
        const outside = wrapAngle(heading - road.entry) > 0 ? road.lanes[0] : road.lanes.at(-1);
        return road.lanes.find(clears) ?? outside ?? preferred;
      }
    }
    return preferred;
  }

  return {
    permits(edge: RoadEdge, direction: TrafficDirection, lane: number, type: VehicleType) {
      const road = passage(edge, direction, type);
      return (
        road.lanes.some((path) => path.lane === lane) && continues(road, type, HORIZON, "through")
      );
    },
    choices(from: LanePath, node: string, candidates: RoadEdge[], type: VehicleType) {
      const heading = sampleLane(from, from.lengthM).heading;
      const turns = new Map<RoadEdge, LanePath>();
      let best = 0;
      let way: "any" | "through" = "any";
      for (const edge of candidates) {
        if (edge.id === from.edgeId) continue;
        const road = passage(edge, edge.from === node ? "forward" : "reverse", type);
        if (!road.lanes.length || !canTurn(heading, road, type)) continue;
        if (way === "any" && continues(road, type, 0, "through")) {
          way = "through";
          best = 0;
          turns.clear();
        }
        let depth = HORIZON;
        while (depth >= best && !continues(road, type, depth, way)) depth--;
        if (depth < best) continue;
        if (depth > best) {
          turns.clear();
          best = depth;
        }
        turns.set(edge, keepLane(road, from, heading, type));
      }
      return turns;
    },
  };
}
