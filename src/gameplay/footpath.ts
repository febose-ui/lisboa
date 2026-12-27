import type { RoadClass, RoadEdge, Vec2, WorldChunk } from "../contracts";

/**
 * Local pedestrian routing over the same OSM road polylines the city renders.
 * Officers may use either direction of a street; motor access and one-way tags
 * do not apply on foot. The network is deliberately small because it is built
 * only from currently streamed chunks.
 */

const WALKABLE: ReadonlySet<RoadClass> = new Set([
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
  "service",
  "pedestrian",
  "path",
]);

export interface FootpathEdge {
  readonly edge: RoadEdge;
  readonly lengthM: number;
  readonly cumulativeM: readonly number[];
}

export interface FootpathNetwork {
  readonly edges: readonly FootpathEdge[];
  readonly adjacency: ReadonlyMap<string, readonly FootpathEdge[]>;
}

interface Projection {
  readonly x: number;
  readonly z: number;
  readonly alongM: number;
  readonly distanceSqM: number;
}

interface SnappedEdge {
  readonly path: FootpathEdge;
  readonly projection: Projection;
}

function measure(points: readonly { readonly x: number; readonly z: number }[]) {
  const cumulativeM = [0];
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    cumulativeM.push(cumulativeM[index - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return { cumulativeM, lengthM: cumulativeM[cumulativeM.length - 1] ?? 0 };
}

export function createFootpathNetwork(chunks: Iterable<WorldChunk>): FootpathNetwork {
  const byId = new Map<string, FootpathEdge>();
  for (const chunk of chunks) {
    for (const edge of chunk.roads) {
      if (
        byId.has(edge.id) ||
        !WALKABLE.has(edge.class) ||
        edge.bridge ||
        edge.tunnel ||
        edge.layer !== 0 ||
        edge.points.length < 2
      )
        continue;
      const { cumulativeM, lengthM } = measure(edge.points);
      if (lengthM < 0.5) continue;
      byId.set(edge.id, { edge, lengthM, cumulativeM });
    }
  }
  const edges = [...byId.values()].sort((a, b) => (a.edge.id < b.edge.id ? -1 : 1));
  const adjacency = new Map<string, FootpathEdge[]>();
  const append = (nodeId: string, edge: FootpathEdge) => {
    const list = adjacency.get(nodeId);
    if (list) list.push(edge);
    else adjacency.set(nodeId, [edge]);
  };
  for (const edge of edges) {
    append(edge.edge.from, edge);
    append(edge.edge.to, edge);
  }
  return { edges, adjacency };
}

function project(path: FootpathEdge, point: Vec2): Projection {
  let best: Projection = { x: 0, z: 0, alongM: 0, distanceSqM: Number.POSITIVE_INFINITY };
  const points = path.edge.points;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lengthSq = vx * vx + vz * vz;
    if (lengthSq < 1e-9) continue;
    const t = Math.min(1, Math.max(0, ((point.x - a.x) * vx + (point.z - a.z) * vz) / lengthSq));
    const x = a.x + vx * t;
    const z = a.z + vz * t;
    const distanceSqM = (point.x - x) ** 2 + (point.z - z) ** 2;
    if (distanceSqM >= best.distanceSqM) continue;
    best = {
      x,
      z,
      alongM: (path.cumulativeM[index - 1] ?? 0) + Math.sqrt(lengthSq) * t,
      distanceSqM,
    };
  }
  return best;
}

function nearestEdge(
  network: FootpathNetwork,
  point: Vec2,
  maxDistanceM = 90,
): SnappedEdge | undefined {
  let best: SnappedEdge | undefined;
  let bestSq = maxDistanceM * maxDistanceM;
  for (const path of network.edges) {
    const first = path.edge.points[0]!;
    const last = path.edge.points[path.edge.points.length - 1]!;
    const minX = Math.min(first.x, last.x) - maxDistanceM;
    const maxX = Math.max(first.x, last.x) + maxDistanceM;
    const minZ = Math.min(first.z, last.z) - maxDistanceM;
    const maxZ = Math.max(first.z, last.z) + maxDistanceM;
    if (point.x < minX || point.x > maxX || point.z < minZ || point.z > maxZ) continue;
    const projection = project(path, point);
    if (projection.distanceSqM < bestSq) {
      bestSq = projection.distanceSqM;
      best = { path, projection };
    }
  }
  return best;
}

function pointAt(path: FootpathEdge, distanceM: number): Vec2 {
  const distance = Math.min(path.lengthM, Math.max(0, distanceM));
  let index = 1;
  while (index < path.cumulativeM.length - 1 && (path.cumulativeM[index] ?? 0) < distance)
    index += 1;
  const a = path.edge.points[index - 1]!;
  const b = path.edge.points[index]!;
  const start = path.cumulativeM[index - 1] ?? 0;
  const end = path.cumulativeM[index] ?? start;
  const t = end > start ? (distance - start) / (end - start) : 0;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function appendDistinct(target: Vec2[], point: Vec2) {
  const last = target[target.length - 1];
  if (last && Math.hypot(last.x - point.x, last.z - point.z) < 0.05) return;
  target.push({ x: point.x, z: point.z });
}

function appendRange(target: Vec2[], path: FootpathEdge, fromM: number, toM: number) {
  const step = 1.8;
  appendDistinct(target, pointAt(path, fromM));
  if (fromM < toM) {
    for (let d = Math.min(toM, Math.ceil(fromM / step) * step + step); d < toM; d += step)
      appendDistinct(target, pointAt(path, d));
  } else {
    for (let d = Math.max(toM, Math.floor(fromM / step) * step - step); d > toM; d -= step)
      appendDistinct(target, pointAt(path, d));
  }
  appendDistinct(target, pointAt(path, toM));
}

interface QueueEntry {
  readonly nodeId: string;
  readonly g: number;
  readonly f: number;
}

function popLowest(queue: QueueEntry[]): QueueEntry | undefined {
  let best = 0;
  for (let index = 1; index < queue.length; index += 1) {
    const a = queue[index]!;
    const b = queue[best]!;
    if (a.f < b.f || (a.f === b.f && a.g < b.g)) best = index;
  }
  return queue.splice(best, 1)[0];
}

/** Route on foot from any point to another, preferring mapped streets and paths. */
export function routeOnFoot(
  network: FootpathNetwork,
  from: Vec2,
  to: Vec2,
  maxExpansions = 4_000,
): readonly Vec2[] | undefined {
  const start = nearestEdge(network, from);
  const goal = nearestEdge(network, to);
  if (!start || !goal) return undefined;
  if (start.path.edge.id === goal.path.edge.id) {
    const points: Vec2[] = [{ ...from }];
    appendRange(points, start.path, start.projection.alongM, goal.projection.alongM);
    appendDistinct(points, to);
    return points;
  }

  const goalPoint = { x: goal.projection.x, z: goal.projection.z };
  const startCost = new Map<string, number>();
  const gScore = new Map<string, number>();
  const parent = new Map<string, { nodeId: string; edge: FootpathEdge }>();
  const queue: QueueEntry[] = [];
  const push = (nodeId: string, g: number) => {
    const node =
      nodeId === start.path.edge.from
        ? start.path.edge.points[0]!
        : nodeId === start.path.edge.to
          ? start.path.edge.points[start.path.edge.points.length - 1]!
          : undefined;
    gScore.set(nodeId, g);
    queue.push({
      nodeId,
      g,
      f: g + (node ? Math.hypot(node.x - goalPoint.x, node.z - goalPoint.z) : 0),
    });
  };
  const seed = (nodeId: string, cost: number) => {
    startCost.set(nodeId, cost);
    push(nodeId, cost);
  };
  seed(start.path.edge.from, start.projection.alongM);
  seed(start.path.edge.to, start.path.lengthM - start.projection.alongM);

  const settled = new Set<string>();
  let bestEnd: { nodeId: string; total: number } | undefined;
  let expansions = 0;
  while (queue.length > 0 && expansions < maxExpansions) {
    const current = popLowest(queue);
    if (!current) break;
    if (settled.has(current.nodeId)) continue;
    if (Math.abs((gScore.get(current.nodeId) ?? Infinity) - current.g) > 1e-6) continue;
    settled.add(current.nodeId);
    expansions += 1;
    const finalCost = (() => {
      if (current.nodeId === goal.path.edge.from) return current.g + goal.projection.alongM;
      if (current.nodeId === goal.path.edge.to)
        return current.g + goal.path.lengthM - goal.projection.alongM;
      return Infinity;
    })();
    if (finalCost < (bestEnd?.total ?? Infinity))
      bestEnd = { nodeId: current.nodeId, total: finalCost };
    if (bestEnd && current.f >= bestEnd.total - 1e-6) break;

    for (const edge of network.adjacency.get(current.nodeId) ?? []) {
      const next = edge.edge.from === current.nodeId ? edge.edge.to : edge.edge.from;
      if (!next || settled.has(next)) continue;
      const g = current.g + edge.lengthM;
      if (g >= (gScore.get(next) ?? Infinity)) continue;
      parent.set(next, { nodeId: current.nodeId, edge });
      push(next, g);
    }
  }
  if (!bestEnd) return undefined;

  const nodeIds = [bestEnd.nodeId];
  const edgeIds: FootpathEdge[] = [];
  for (let nodeId = bestEnd.nodeId; parent.has(nodeId);) {
    const stepBack = parent.get(nodeId)!;
    edgeIds.unshift(stepBack.edge);
    nodeIds.unshift(stepBack.nodeId);
    nodeId = stepBack.nodeId;
  }

  const points: Vec2[] = [{ ...from }];
  const firstNode = nodeIds[0]!;
  appendRange(
    points,
    start.path,
    start.projection.alongM,
    firstNode === start.path.edge.from ? 0 : start.path.lengthM,
  );
  for (let index = 0; index < edgeIds.length; index += 1) {
    const path = edgeIds[index]!;
    const nodeId = nodeIds[index]!;
    const reverse = path.edge.to === nodeId;
    appendRange(points, path, reverse ? path.lengthM : 0, reverse ? 0 : path.lengthM);
  }
  const lastNode = nodeIds[nodeIds.length - 1]!;
  appendRange(
    points,
    goal.path,
    lastNode === goal.path.edge.from ? 0 : goal.path.lengthM,
    goal.projection.alongM,
  );
  appendDistinct(points, to);
  return points;
}

/**
 * Routes on foot over whichever chunks are currently streamed, rebuilding the
 * network only when the set of loaded chunk objects changes.
 */
export function createStreamedFootRouter(
  chunks: () => Iterable<WorldChunk>,
  maxExpansions = 1_500,
): (from: Vec2, to: Vec2) => readonly Vec2[] | undefined {
  let cached: readonly WorldChunk[] = [];
  let network: FootpathNetwork | undefined;
  return (from, to) => {
    const current = [...chunks()];
    if (
      !network ||
      current.length !== cached.length ||
      current.some((chunk, index) => chunk !== cached[index])
    ) {
      cached = current;
      network = createFootpathNetwork(current);
    }
    return routeOnFoot(network, from, to, maxExpansions);
  };
}
