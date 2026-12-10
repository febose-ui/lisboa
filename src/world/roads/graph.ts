import type {
  RoadClass,
  RoadEdge,
  RoadGraph,
  RoadGraphData,
  RoadJunction,
  RoadNode,
  TrafficLight,
  TravelDirection,
  Vec2,
} from "../../contracts";

const ROAD_CLASSES: ReadonlySet<RoadClass> = new Set<RoadClass>([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "service",
  "living_street",
  "pedestrian",
  "path",
]);

const TRAVEL_DIRECTIONS: ReadonlySet<TravelDirection> = new Set<TravelDirection>([
  "both",
  "forward",
  "reverse",
]);

const JUNCTION_KINDS: ReadonlySet<RoadJunction["kind"]> = new Set<RoadJunction["kind"]>([
  "intersection",
  "roundabout",
]);

export class RoadGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoadGraphError";
  }
}

function fail(message: string): never {
  throw new RoadGraphError(message);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkPosition(value: unknown, label: string): void {
  if (!value || typeof value !== "object") fail(`${label} must be an object`);
  const point = value as Partial<Vec2>;
  if (!isFiniteNumber(point.x) || !isFiniteNumber(point.z)) {
    fail(`${label} needs finite x and z`);
  }
}

function checkNode(node: unknown, index: number, ids: Set<string>): RoadNode {
  if (!node || typeof node !== "object") fail(`Node ${index} must be an object`);
  const candidate = node as Partial<RoadNode>;
  if (typeof candidate.id !== "string" || candidate.id.length === 0) {
    fail(`Node ${index} needs a non-empty id`);
  }
  if (ids.has(candidate.id)) fail(`Duplicate node id ${candidate.id}`);
  ids.add(candidate.id);
  checkPosition(candidate.position, `Node ${candidate.id}`);
  if (!isFiniteNumber(candidate.position?.y)) {
    fail(`Node ${candidate.id} needs a finite y`);
  }
  return candidate as RoadNode;
}

function checkEdge(
  edge: unknown,
  index: number,
  nodeIds: ReadonlySet<string>,
  ids: Set<string>,
): RoadEdge {
  if (!edge || typeof edge !== "object") fail(`Edge ${index} must be an object`);
  const candidate = edge as Partial<RoadEdge>;
  if (typeof candidate.id !== "string" || candidate.id.length === 0) {
    fail(`Edge ${index} needs a non-empty id`);
  }
  if (ids.has(candidate.id)) fail(`Duplicate edge id ${candidate.id}`);
  ids.add(candidate.id);
  if (typeof candidate.from !== "string" || !nodeIds.has(candidate.from)) {
    fail(`Edge ${candidate.id} starts at unknown node ${String(candidate.from)}`);
  }
  if (typeof candidate.to !== "string" || !nodeIds.has(candidate.to)) {
    fail(`Edge ${candidate.id} ends at unknown node ${String(candidate.to)}`);
  }
  if (!Array.isArray(candidate.points) || candidate.points.length < 2) {
    fail(`Edge ${candidate.id} needs at least two points`);
  }
  for (const [pointIndex, point] of candidate.points.entries()) {
    checkPosition(point, `Edge ${candidate.id} point ${pointIndex}`);
  }
  if (!isFiniteNumber(candidate.points[0]?.y)) fail(`Edge ${candidate.id} point 0 needs y`);
  if (!isFiniteNumber(candidate.points[candidate.points.length - 1]?.y)) {
    fail(`Edge ${candidate.id} last point needs y`);
  }
  if (typeof candidate.class !== "string" || !ROAD_CLASSES.has(candidate.class as RoadClass)) {
    fail(`Edge ${candidate.id} has unknown class ${String(candidate.class)}`);
  }
  if (typeof candidate.oneway !== "string" || !TRAVEL_DIRECTIONS.has(candidate.oneway)) {
    fail(`Edge ${candidate.id} has unknown travel direction ${String(candidate.oneway)}`);
  }
  if (!isFiniteNumber(candidate.lanes) || candidate.lanes < 0) {
    fail(`Edge ${candidate.id} needs a non-negative lane count`);
  }
  if (!isFiniteNumber(candidate.speedKph) || candidate.speedKph < 0) {
    fail(`Edge ${candidate.id} needs a non-negative speed`);
  }
  if (!isFiniteNumber(candidate.layer)) fail(`Edge ${candidate.id} needs a numeric layer`);
  if (typeof candidate.bridge !== "boolean") fail(`Edge ${candidate.id} needs a bridge flag`);
  if (typeof candidate.tunnel !== "boolean") fail(`Edge ${candidate.id} needs a tunnel flag`);
  return candidate as RoadEdge;
}

/**
 * Validates serialized contract data before it reaches the runtime. The road graph
 * is the shared navigation surface, so a broken reference must fail loudly rather
 * than silently strand a vehicle.
 */
export function validateRoadGraphData(data: RoadGraphData): RoadGraphData {
  if (!data || typeof data !== "object") fail("Road graph data must be an object");
  if (!Array.isArray(data.nodes)) fail("Road graph nodes must be an array");
  if (!Array.isArray(data.edges)) fail("Road graph edges must be an array");
  if (!Array.isArray(data.junctions)) fail("Road graph junctions must be an array");
  if (!Array.isArray(data.trafficLights)) fail("Road graph traffic lights must be an array");

  const nodeIds = new Set<string>();
  data.nodes.forEach((node, index) => checkNode(node, index, nodeIds));

  const edgeIds = new Set<string>();
  data.edges.forEach((edge, index) => checkEdge(edge, index, nodeIds, edgeIds));

  const junctionIds = new Set<string>();
  for (const [index, junction] of data.junctions.entries()) {
    if (!junction || typeof junction !== "object") fail(`Junction ${index} must be an object`);
    if (typeof junction.id !== "string" || junction.id.length === 0) {
      fail(`Junction ${index} needs a non-empty id`);
    }
    if (junctionIds.has(junction.id)) fail(`Duplicate junction id ${junction.id}`);
    junctionIds.add(junction.id);
    if (!Array.isArray(junction.nodeIds) || junction.nodeIds.length === 0) {
      fail(`Junction ${junction.id} needs at least one node`);
    }
    for (const nodeId of junction.nodeIds) {
      if (!nodeIds.has(nodeId)) fail(`Junction ${junction.id} references unknown node ${nodeId}`);
    }
    if (!JUNCTION_KINDS.has(junction.kind)) {
      fail(`Junction ${junction.id} has unknown kind ${String(junction.kind)}`);
    }
    if (!Array.isArray(junction.trafficLightIds)) {
      fail(`Junction ${junction.id} needs a traffic light list`);
    }
    for (const lightId of junction.trafficLightIds) {
      if (typeof lightId !== "string") fail(`Junction ${junction.id} has a non-string light id`);
    }
  }

  const lightIds = new Set<string>();
  for (const [index, light] of data.trafficLights.entries()) {
    const candidate = light as Partial<TrafficLight> | null;
    if (!candidate || typeof candidate !== "object")
      fail(`Traffic light ${index} must be an object`);
    if (typeof candidate.id !== "string" || candidate.id.length === 0) {
      fail(`Traffic light ${index} needs a non-empty id`);
    }
    if (lightIds.has(candidate.id)) fail(`Duplicate traffic light id ${candidate.id}`);
    lightIds.add(candidate.id);
    if (typeof candidate.nodeId !== "string" || !nodeIds.has(candidate.nodeId)) {
      fail(`Traffic light ${candidate.id} references unknown node ${String(candidate.nodeId)}`);
    }
    if (!Array.isArray(candidate.controlledEdgeIds)) {
      fail(`Traffic light ${candidate.id} needs a controlled edge list`);
    }
    for (const edgeId of candidate.controlledEdgeIds) {
      if (typeof edgeId !== "string" || !edgeIds.has(edgeId)) {
        fail(`Traffic light ${candidate.id} controls unknown edge ${String(edgeId)}`);
      }
    }
  }

  for (const junction of data.junctions) {
    for (const lightId of junction.trafficLightIds) {
      if (!lightIds.has(lightId)) {
        fail(`Junction ${junction.id} references unknown traffic light ${lightId}`);
      }
    }
  }

  return data;
}

export type RoadGraphDirection = "forward" | "reverse";

export interface RoadGraphIndex extends RoadGraph {
  readonly data: RoadGraphData;
  /** Edges whose geometry can be traversed into this node. */
  incoming(nodeId: string): readonly RoadEdge[];
  /** True when this edge can be driven from `nodeId` along its geometry. */
  canTraverse(edge: RoadEdge, nodeId: string): boolean;
  /** Neighbouring nodes reachable in one traversal. */
  neighbours(nodeId: string): readonly RoadNode[];
}

const EMPTY_EDGES: readonly RoadEdge[] = Object.freeze([]);

function sortEdges(edges: RoadEdge[]): RoadEdge[] {
  return edges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Builds the runtime navigation graph from serialized contract data. Nodes stay
 * exactly as the builder emitted them, so layer-qualified bridge nodes and shared
 * seam nodes keep their identity; edges only join where both endpoints are the
 * same node id.
 */
export function createRoadGraph(data: RoadGraphData): RoadGraphIndex {
  validateRoadGraphData(data);
  const nodes = new Map<string, RoadNode>(data.nodes.map((node) => [node.id, node]));
  const edges = new Map<string, RoadEdge>(data.edges.map((edge) => [edge.id, edge]));
  const junctions = new Map<string, RoadJunction>(
    data.junctions.map((junction) => [junction.id, junction]),
  );
  const trafficLights = new Map<string, TrafficLight>(
    data.trafficLights.map((light) => [light.id, light]),
  );

  const outgoing = new Map<string, RoadEdge[]>();
  const incoming = new Map<string, RoadEdge[]>();
  const append = (map: Map<string, RoadEdge[]>, key: string, edge: RoadEdge) => {
    const list = map.get(key);
    if (list) list.push(edge);
    else map.set(key, [edge]);
  };

  for (const edge of data.edges) {
    if (edge.oneway !== "reverse") append(outgoing, edge.from, edge);
    if (edge.oneway !== "forward") append(outgoing, edge.to, edge);
    if (edge.oneway !== "forward") append(incoming, edge.from, edge);
    if (edge.oneway !== "reverse") append(incoming, edge.to, edge);
  }
  for (const list of outgoing.values()) sortEdges(list);
  for (const list of incoming.values()) sortEdges(list);

  const canTraverse = (edge: RoadEdge, nodeId: string): boolean => {
    if (edge.from === nodeId && edge.oneway !== "reverse") return true;
    if (edge.to === nodeId && edge.oneway !== "forward") return true;
    return false;
  };

  return {
    data,
    nodes,
    edges,
    junctions,
    trafficLights,
    outgoing: (nodeId) => outgoing.get(nodeId) ?? EMPTY_EDGES,
    incoming: (nodeId) => incoming.get(nodeId) ?? EMPTY_EDGES,
    canTraverse,
    neighbours: (nodeId) => {
      const result: RoadNode[] = [];
      const seen = new Set<string>();
      for (const edge of outgoing.get(nodeId) ?? EMPTY_EDGES) {
        const otherId = edge.from === nodeId ? edge.to : edge.from;
        if (seen.has(otherId)) continue;
        seen.add(otherId);
        const node = nodes.get(otherId);
        if (node) result.push(node);
      }
      return result;
    },
    nearestNode: (point: Vec2, maxDistance = Number.POSITIVE_INFINITY) => {
      let best: RoadNode | undefined;
      let bestDistance = maxDistance;
      for (const node of data.nodes) {
        const distance = Math.hypot(node.position.x - point.x, node.position.z - point.z);
        if (distance > bestDistance) continue;
        if (!best || distance < bestDistance) {
          best = node;
          bestDistance = distance;
        } else if (distance === bestDistance && node.id < best.id) {
          best = node;
        }
      }
      return best;
    },
  };
}

/** JSON decoder for the graph shipped next to the chunk manifest. */
export function parseRoadGraphData(text: string): RoadGraphData {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RoadGraphError("Road graph is not valid JSON");
  }
  if (!value || typeof value !== "object") throw new RoadGraphError("Road graph must be an object");
  const candidate = value as Partial<RoadGraphData>;
  return validateRoadGraphData({
    nodes: candidate.nodes as RoadGraphData["nodes"],
    edges: candidate.edges as RoadGraphData["edges"],
    junctions: candidate.junctions as RoadGraphData["junctions"],
    trafficLights: candidate.trafficLights as RoadGraphData["trafficLights"],
  });
}

/** Convenience for callers that only hold serialized data. */
export function parseRoadGraph(text: string): RoadGraphIndex {
  return createRoadGraph(parseRoadGraphData(text));
}

/** Breadth-first reachability that respects one-way edges. */
export function canReach(graph: RoadGraph, fromNodeId: string, toNodeId: string): boolean {
  if (fromNodeId === toNodeId) return graph.nodes.has(fromNodeId);
  const visited = new Set<string>([fromNodeId]);
  const queue = [fromNodeId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) break;
    for (const edge of graph.outgoing(current)) {
      const next = edge.from === current ? edge.to : edge.from;
      if (next === toNodeId) return true;
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }
  return false;
}

export function reachableNodes(graph: RoadGraph, fromNodeId: string): ReadonlySet<string> {
  const visited = new Set<string>();
  if (!graph.nodes.has(fromNodeId)) return visited;
  visited.add(fromNodeId);
  const queue = [fromNodeId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) break;
    for (const edge of graph.outgoing(current)) {
      const next = edge.from === current ? edge.to : edge.from;
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }
  return visited;
}

export interface BridgeApproachGap {
  readonly edgeId: string;
  readonly nodeId: string;
  readonly layer: number;
  readonly position: Vec2;
  /** Nodes at the same coordinate on another layer (for example the ground road). */
  readonly coincidentNodeIds: readonly string[];
  readonly sameLayerNeighbours: readonly string[];
}

function coincidentKey(point: Vec2): string {
  return `${Math.round(point.x * 10)}:${Math.round(point.z * 10)}`;
}

/**
 * Finds bridge or viaduct stubs that never join a road on their own layer. When
 * a bridge way and a ground way share an OSM node but different layers, the graph
 * keeps both nodes apart by design; a connector or ramp edge is required for a
 * vehicle to leave the deck. This report is what tells the data pipeline which
 * approaches are missing.
 */
export function findBridgeApproachGaps(graph: RoadGraph): readonly BridgeApproachGap[] {
  const byPosition = new Map<string, string[]>();
  const incidentByNode = new Map<string, RoadEdge[]>();
  for (const node of graph.nodes.values()) {
    const key = coincidentKey(node.position);
    const list = byPosition.get(key);
    if (list) list.push(node.id);
    else byPosition.set(key, [node.id]);
  }
  for (const edge of graph.edges.values()) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = incidentByNode.get(nodeId);
      if (list) list.push(edge);
      else incidentByNode.set(nodeId, [edge]);
    }
  }

  const gaps: BridgeApproachGap[] = [];
  for (const edge of graph.edges.values()) {
    if (!edge.bridge) continue;
    for (const nodeId of [edge.from, edge.to]) {
      const node = graph.nodes.get(nodeId);
      if (!node) continue;
      const neighbours = new Set<string>();
      let sameLayerDegree = 0;
      for (const candidate of incidentByNode.get(nodeId) ?? []) {
        if (candidate.id === edge.id || candidate.layer !== edge.layer) continue;
        sameLayerDegree += 1;
        if (candidate.from === nodeId) neighbours.add(candidate.to);
        else if (candidate.to === nodeId) neighbours.add(candidate.from);
      }
      if (sameLayerDegree > 0) continue;
      const coincident = (byPosition.get(coincidentKey(node.position)) ?? []).filter(
        (id) => id !== nodeId,
      );
      gaps.push({
        edgeId: edge.id,
        nodeId,
        layer: edge.layer,
        position: node.position,
        coincidentNodeIds: coincident.sort(),
        sameLayerNeighbours: [...neighbours].sort(),
      });
    }
  }
  return gaps.sort((a, b) =>
    a.edgeId === b.edgeId ? a.nodeId.localeCompare(b.nodeId) : a.edgeId.localeCompare(b.edgeId),
  );
}
