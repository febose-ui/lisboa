import type { RoadClass, RoadEdge, RoadGraph, Vec2 } from "../contracts";

/**
 * Road-based A* routing for the W13 GPS.
 *
 * - Traversal is delegated to `RoadGraph.outgoing`, so `forward`, `reverse`
 *   and `both` edges obey the graph's one-way rules.
 * - An optional turn policy distinguishes arrivals at restricted junctions.
 * - Edge `points` are preserved in order (reversed only when driving an edge
 *   against its stored direction), so curved roads stay curved on the map.
 * - Cost is travel time in seconds; the heuristic is straight-line distance
 *   divided by the fastest edge in the graph, which keeps A* admissible.
 */

export type RouteStatus =
  "ok" | "no-start-position" | "start-off-network" | "goal-off-network" | "unreachable";

export interface SnappedPoint {
  readonly nodeId: string;
  readonly point: Vec2;
  readonly distanceM: number;
}

export interface RoutePlan {
  readonly status: RouteStatus;
  readonly requestedStart: Vec2;
  readonly requestedGoal: Vec2;
  readonly start: SnappedPoint | null;
  readonly goal: SnappedPoint | null;
  /** On-road polyline from the snapped start to the snapped goal. */
  readonly points: readonly Vec2[];
  readonly nodeIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly distanceM: number;
  readonly durationS: number;
}

export interface RouteTurnPolicy {
  /** Whether turn permissions at this node depend on the arriving edge. */
  tracksIncoming(nodeId: string): boolean;
  allows(viaNodeId: string, incoming: RoadEdge, outgoing: RoadEdge): boolean;
}

export interface RouteOptions {
  /** Maximum distance from a requested point to the nearest road node. */
  readonly maxSnapDistanceM?: number;
  /** Lower bound for missing or implausible `speedKph` values. */
  readonly minSpeedKph?: number;
  /** Safety valve for pathological graphs. */
  readonly maxExpansions?: number;
  readonly turnPolicy?: RouteTurnPolicy;
}

export const DEFAULT_SNAP_DISTANCE_M = 80;

const CLASS_SPEED_KPH: Readonly<Record<RoadClass, number>> = {
  motorway: 90,
  trunk: 70,
  primary: 50,
  secondary: 40,
  tertiary: 35,
  residential: 30,
  unclassified: 30,
  service: 20,
  living_street: 15,
  pedestrian: 8,
  path: 8,
};

export function edgeSpeedKph(edge: RoadEdge): number {
  const fallback = CLASS_SPEED_KPH[edge.class] ?? 30;
  return Math.min(160, Math.max(5, edge.speedKph > 0 ? edge.speedKph : fallback));
}

export function edgeSpeedMps(edge: RoadEdge): number {
  return edgeSpeedKph(edge) / 3.6;
}

export function planarDistance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function polylineLength(points: readonly Vec2[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (previous && current) total += planarDistance(previous, current);
  }
  return total;
}

function toPlanar(point: { readonly x: number; readonly z: number }): Vec2 {
  return { x: point.x, z: point.z };
}

/** Edge points in the direction of travel from `fromNodeId`. */
export function orientedEdgePoints(
  edge: RoadEdge,
  fromNodeId: string,
  graph: RoadGraph,
): readonly Vec2[] {
  const source = graph.nodes.get(edge.from);
  const target = graph.nodes.get(edge.to);
  let points: Vec2[];
  if (edge.points.length >= 2) {
    points = edge.points.map(toPlanar);
  } else {
    points = [source?.position, target?.position]
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .map(toPlanar);
  }
  if (edge.from !== fromNodeId) points = points.reverse();
  return points;
}

function appendDistinct(target: Vec2[], points: readonly Vec2[]): void {
  for (const point of points) {
    const previous = target[target.length - 1];
    if (
      previous &&
      Math.abs(previous.x - point.x) < 1e-6 &&
      Math.abs(previous.z - point.z) < 1e-6
    ) {
      continue;
    }
    target.push({ x: point.x, z: point.z });
  }
}

interface QueueEntry {
  readonly key: string;
  readonly nodeId: string;
  readonly incoming?: RoadEdge;
  readonly f: number;
  readonly h: number;
  readonly seq: number;
}

/**
 * Binary min-heap ordered by f, then h, then insertion sequence. The sequence
 * tie-break keeps equal-cost routes identical between runs.
 */
class RouteQueue {
  readonly #items: QueueEntry[] = [];

  get size(): number {
    return this.#items.length;
  }

  push(entry: QueueEntry): void {
    this.#items.push(entry);
    let index = this.#items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const parentEntry = this.#items[parent];
      const entryItem = this.#items[index];
      if (!parentEntry || !entryItem || !before(entryItem, parentEntry)) break;
      this.#items[parent] = entryItem;
      this.#items[index] = parentEntry;
      index = parent;
    }
  }

  pop(): QueueEntry | undefined {
    const first = this.#items[0];
    const last = this.#items.pop();
    if (!first || !last) return first;
    if (this.#items.length === 0) return first;
    this.#items[0] = last;
    let index = 0;
    for (;;) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;
      const smallestEntry = this.#items[smallest];
      const leftEntry = this.#items[left];
      const rightEntry = this.#items[right];
      if (leftEntry && smallestEntry && before(leftEntry, smallestEntry)) smallest = left;
      const nextSmallest = this.#items[smallest];
      if (rightEntry && nextSmallest && before(rightEntry, nextSmallest)) smallest = right;
      if (smallest === index) break;
      const swapA = this.#items[index];
      const swapB = this.#items[smallest];
      if (!swapA || !swapB) break;
      this.#items[index] = swapB;
      this.#items[smallest] = swapA;
      index = smallest;
    }
    return first;
  }
}

function before(a: QueueEntry, b: QueueEntry): boolean {
  if (a.f !== b.f) return a.f < b.f;
  if (a.h !== b.h) return a.h < b.h;
  return a.seq < b.seq;
}

function emptyPlan(
  status: Exclude<RouteStatus, "ok">,
  requestedStart: Vec2,
  requestedGoal: Vec2,
  start: SnappedPoint | null,
  goal: SnappedPoint | null,
): RoutePlan {
  return {
    status,
    requestedStart,
    requestedGoal,
    start,
    goal,
    points: [],
    nodeIds: [],
    edgeIds: [],
    distanceM: 0,
    durationS: 0,
  };
}

/** A failed plan with no snapped endpoints, useful before a player exists. */
export function emptyRoutePlan(
  status: Exclude<RouteStatus, "ok">,
  requestedStart: Vec2,
  requestedGoal: Vec2,
): RoutePlan {
  return emptyPlan(status, requestedStart, requestedGoal, null, null);
}

export function planRoute(
  graph: RoadGraph,
  requestedStart: Vec2,
  requestedGoal: Vec2,
  options: RouteOptions = {},
): RoutePlan {
  const maxSnap = options.maxSnapDistanceM ?? DEFAULT_SNAP_DISTANCE_M;
  const maxExpansions = options.maxExpansions ?? 100_000;
  const turnPolicy = options.turnPolicy;

  const startNode = graph.nearestNode(requestedStart, maxSnap);
  const goalNode = graph.nearestNode(requestedGoal, maxSnap);
  const start: SnappedPoint | null = startNode
    ? {
        nodeId: startNode.id,
        point: toPlanar(startNode.position),
        distanceM: planarDistance(requestedStart, startNode.position),
      }
    : null;
  const goal: SnappedPoint | null = goalNode
    ? {
        nodeId: goalNode.id,
        point: toPlanar(goalNode.position),
        distanceM: planarDistance(requestedGoal, goalNode.position),
      }
    : null;

  if (!startNode || !start) {
    return emptyPlan("start-off-network", requestedStart, requestedGoal, start, goal);
  }
  if (!goalNode || !goal) {
    return emptyPlan("goal-off-network", requestedStart, requestedGoal, start, goal);
  }
  if (startNode.id === goalNode.id) {
    return {
      status: "ok",
      requestedStart,
      requestedGoal,
      start,
      goal,
      points: [start.point],
      nodeIds: [startNode.id],
      edgeIds: [],
      distanceM: 0,
      durationS: 0,
    };
  }

  let fastestMps = 5 / 3.6;
  for (const edge of graph.edges.values()) {
    fastestMps = Math.max(fastestMps, edgeSpeedMps(edge));
  }
  const heuristic = (nodeId: string): number => {
    const node = graph.nodes.get(nodeId);
    if (!node) return 0;
    return planarDistance(node.position, goalNode.position) / fastestMps;
  };

  const stateKey = (nodeId: string, incoming?: RoadEdge): string => {
    if (!turnPolicy) return nodeId;
    return incoming ? JSON.stringify([nodeId, incoming.id]) : `node:${nodeId}`;
  };
  const startKey = stateKey(startNode.id);
  const queue = new RouteQueue();
  const best = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, { readonly key: string; readonly edgeId: string }>();
  const closed = new Set<string>();
  let sequence = 0;
  const startHeuristic = heuristic(startNode.id);
  queue.push({
    key: startKey,
    nodeId: startNode.id,
    f: startHeuristic,
    h: startHeuristic,
    seq: 0,
  });

  let goalKey: string | undefined;
  let expansions = 0;

  while (queue.size > 0) {
    const current = queue.pop();
    if (!current) break;
    if (closed.has(current.key)) continue;
    closed.add(current.key);
    if (current.nodeId === goalNode.id) {
      goalKey = current.key;
      break;
    }
    if (expansions >= maxExpansions) break;
    expansions += 1;

    const currentCost = best.get(current.key);
    if (currentCost === undefined) continue;
    for (const edge of graph.outgoing(current.nodeId)) {
      const neighborId =
        edge.from === current.nodeId ? edge.to : edge.to === current.nodeId ? edge.from : undefined;
      if (!neighborId || neighborId === current.nodeId) continue;
      if (
        turnPolicy &&
        current.incoming &&
        !turnPolicy.allows(current.nodeId, current.incoming, edge)
      )
        continue;
      const incoming = turnPolicy?.tracksIncoming(neighborId) ? edge : undefined;
      const neighborKey = stateKey(neighborId, incoming);
      if (closed.has(neighborKey)) continue;
      const points = orientedEdgePoints(edge, current.nodeId, graph);
      const length = polylineLength(points);
      const tentative = currentCost + length / edgeSpeedMps(edge);
      const previous = best.get(neighborKey);
      if (previous !== undefined && tentative >= previous) continue;
      best.set(neighborKey, tentative);
      cameFrom.set(neighborKey, { key: current.key, edgeId: edge.id });
      const h = heuristic(neighborId);
      sequence += 1;
      queue.push({
        key: neighborKey,
        nodeId: neighborId,
        incoming,
        f: tentative + h,
        h,
        seq: sequence,
      });
    }
  }

  if (goalKey === undefined) {
    return emptyPlan("unreachable", requestedStart, requestedGoal, start, goal);
  }

  const reversedEdges: string[] = [];
  let cursor = goalKey;
  while (cursor !== startKey) {
    const parent = cameFrom.get(cursor);
    if (!parent) return emptyPlan("unreachable", requestedStart, requestedGoal, start, goal);
    reversedEdges.push(parent.edgeId);
    cursor = parent.key;
  }
  const edgeIds = reversedEdges.reverse();

  const points: Vec2[] = [];
  const nodeIds: string[] = [startNode.id];
  let nodeId = startNode.id;
  let durationS = 0;
  for (const edgeId of edgeIds) {
    const edge = graph.edges.get(edgeId);
    if (!edge) return emptyPlan("unreachable", requestedStart, requestedGoal, start, goal);
    const oriented = orientedEdgePoints(edge, nodeId, graph);
    appendDistinct(points, oriented);
    durationS += polylineLength(oriented) / edgeSpeedMps(edge);
    nodeId = edge.from === nodeId ? edge.to : edge.from;
    nodeIds.push(nodeId);
  }

  if (points.length === 0) points.push(start.point);

  return {
    status: "ok",
    requestedStart,
    requestedGoal,
    start,
    goal,
    points,
    nodeIds,
    edgeIds,
    distanceM: polylineLength(points),
    durationS,
  };
}

/** Compact payload for the W15 `data-route` diagnostic. */
export function routeDiagnostics(
  plan: RoutePlan | null,
): { readonly points: number; readonly distanceM: number } | null {
  if (!plan || plan.status !== "ok" || plan.points.length < 2) return null;
  return {
    points: plan.points.length,
    distanceM: Math.round(plan.distanceM * 10) / 10,
  };
}

export function routeBounds(points: readonly Vec2[]): {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
} | null {
  if (points.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minZ = Math.min(minZ, point.z);
    maxX = Math.max(maxX, point.x);
    maxZ = Math.max(maxZ, point.z);
  }
  return { minX, minZ, maxX, maxZ };
}
