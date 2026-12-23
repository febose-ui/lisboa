import type { RoadEdge, RoadGraph, Vec2 } from "../../contracts";
import { traversesFrom } from "./profile";

export interface RoundaboutRing {
  readonly id: string;
  /** Ordered traversal edges around the ring. */
  readonly edgeIds: readonly string[];
  /** Ordered node ids, without repeating the first node. */
  readonly nodeIds: readonly string[];
  readonly center: Vec2;
  readonly y: number;
  readonly radius: number;
  readonly length: number;
  readonly direction: "clockwise" | "counterclockwise";
  readonly oneWay: boolean;
}

interface Component {
  readonly edges: RoadEdge[];
}

function connectedComponents(edges: readonly RoadEdge[]): Component[] {
  const byNode = new Map<string, RoadEdge[]>();
  for (const edge of edges) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = byNode.get(nodeId);
      if (list) list.push(edge);
      else byNode.set(nodeId, [edge]);
    }
  }

  const seen = new Set<string>();
  const components: Component[] = [];
  for (const edge of edges) {
    if (seen.has(edge.id)) continue;
    const component: RoadEdge[] = [];
    const queue: RoadEdge[] = [edge];
    seen.add(edge.id);
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;
      component.push(current);
      for (const nodeId of [current.from, current.to]) {
        for (const neighbour of byNode.get(nodeId) ?? []) {
          if (seen.has(neighbour.id)) continue;
          seen.add(neighbour.id);
          queue.push(neighbour);
        }
      }
    }
    components.push({ edges: component });
  }
  return components;
}

function nextEdge(
  candidates: readonly RoadEdge[],
  fromNodeId: string,
  previousEdgeId: string,
  unused: ReadonlySet<string>,
): RoadEdge | undefined {
  const options = candidates
    .filter(
      (edge) =>
        edge.id !== previousEdgeId && traversesFrom(edge, fromNodeId) && edge.from !== edge.to,
    )
    .sort((a, b) => {
      const aFresh = unused.has(a.id) ? 0 : 1;
      const bFresh = unused.has(b.id) ? 0 : 1;
      return aFresh === bFresh ? a.id.localeCompare(b.id) : aFresh - bFresh;
    });
  return options[0];
}

function buildRing(graph: RoadGraph, component: RoadEdge[]): RoundaboutRing | undefined {
  const candidates = [...component].sort((a, b) => a.id.localeCompare(b.id));
  const start = candidates[0];
  if (!start) return undefined;
  const unused = new Set(candidates.map((edge) => edge.id));
  const startNodeId = start.oneway === "reverse" ? start.to : start.from;
  const edgeIds: string[] = [];
  const nodeIds: string[] = [];
  let currentEdge: RoadEdge | undefined = start;
  let currentNodeId = startNodeId;

  for (let guard = 0; guard <= candidates.length + 1 && currentEdge; guard += 1) {
    edgeIds.push(currentEdge.id);
    nodeIds.push(currentNodeId);
    unused.delete(currentEdge.id);
    const nextNodeId = currentEdge.from === currentNodeId ? currentEdge.to : currentEdge.from;
    if (nextNodeId === startNodeId) {
      currentNodeId = nextNodeId;
      currentEdge = undefined;
      break;
    }
    const next = nextEdge(candidates, nextNodeId, currentEdge.id, unused);
    if (!next) return undefined;
    currentNodeId = nextNodeId;
    currentEdge = next;
  }

  if (currentEdge || edgeIds.length < 3 || currentNodeId !== startNodeId) return undefined;
  // Every node must be used by exactly two candidate edges, otherwise this is a
  // junction cluster rather than a closed roundabout.
  const degree = new Map<string, number>();
  for (const edge of candidates) {
    for (const nodeId of [edge.from, edge.to]) {
      degree.set(nodeId, (degree.get(nodeId) ?? 0) + 1);
    }
  }
  for (const nodeId of nodeIds) {
    if ((degree.get(nodeId) ?? 0) !== 2) return undefined;
  }

  const nodes = nodeIds
    .map((nodeId) => graph.nodes.get(nodeId))
    .filter((node): node is NonNullable<typeof node> => node !== undefined);
  if (nodes.length !== nodeIds.length) return undefined;

  let centerX = 0;
  let centerZ = 0;
  let y = 0;
  let length = 0;
  let shoelace = 0;
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    const next = nodes[(index + 1) % nodes.length];
    if (!node || !next) continue;
    centerX += node.position.x;
    centerZ += node.position.z;
    y += node.position.y;
    length += Math.hypot(next.position.x - node.position.x, next.position.z - node.position.z);
    shoelace += node.position.x * next.position.z - next.position.x * node.position.z;
  }
  centerX /= nodes.length;
  centerZ /= nodes.length;
  y /= nodes.length;
  const radius =
    nodes.reduce(
      (total, node) => total + Math.hypot(node.position.x - centerX, node.position.z - centerZ),
      0,
    ) / nodes.length;

  return {
    id: `roundabout:${edgeIds.slice().sort()[0] ?? start.id}`,
    edgeIds,
    nodeIds,
    center: { x: centerX, z: centerZ },
    y,
    radius,
    length,
    direction: shoelace > 0 ? "clockwise" : "counterclockwise",
    oneWay: edgeIds.every((edgeId) => {
      const edge = graph.edges.get(edgeId);
      return edge !== undefined && edge.oneway !== "both";
    }),
  };
}

/**
 * Extracts closed roundabout rings from the serialized graph. W02 marks nodes on
 * a `junction=roundabout` way as roundabout junctions, so ring edges are exactly
 * the edges between two such nodes. Ring order follows the permitted travel
 * direction, which also proves the one-way rule for traffic AI.
 */
export function findRoundaboutRings(graph: RoadGraph): readonly RoundaboutRing[] {
  const roundaboutNodes = new Set<string>();
  for (const junction of graph.junctions.values()) {
    if (junction.kind !== "roundabout") continue;
    for (const nodeId of junction.nodeIds) roundaboutNodes.add(nodeId);
  }
  if (roundaboutNodes.size < 3) return [];
  const candidates = [...graph.edges.values()].filter(
    (edge) => roundaboutNodes.has(edge.from) && roundaboutNodes.has(edge.to),
  );
  if (candidates.length < 3) return [];

  const rings: RoundaboutRing[] = [];
  for (const component of connectedComponents(candidates)) {
    const ring = buildRing(graph, component.edges);
    if (ring) rings.push(ring);
  }
  return rings.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Streamed tiles carry no junction marks. A roundabout is still recognisable as
 * one way whose one-way pieces close into a circle.
 */
export function inferRoundaboutRings(edges: readonly RoadEdge[]): RoundaboutRing[] {
  const ways = new Map<string, RoadEdge[]>();
  for (const edge of edges) {
    if (edge.oneway === "both" || edge.bridge || edge.tunnel) continue;
    if (edge.class === "path" || edge.class === "pedestrian") continue;
    const way = /^(way\/\d+)/u.exec(edge.id)?.[1];
    if (!way) continue;
    const list = ways.get(way);
    if (list) list.push(edge);
    else ways.set(way, [edge]);
  }
  const rings: RoundaboutRing[] = [];
  for (const [id, pieces] of ways) {
    if (pieces.length < 5) continue;
    const after = new Map<string, RoadEdge>();
    for (const edge of pieces) {
      const start = edge.oneway === "reverse" ? edge.to : edge.from;
      if (after.has(start)) break;
      after.set(start, edge);
    }
    if (after.size !== pieces.length) continue;
    const first = pieces[0]!;
    const startNodeId = first.oneway === "reverse" ? first.to : first.from;
    const ordered: RoadEdge[] = [];
    let cursor = startNodeId;
    for (let count = 0; count < pieces.length; count += 1) {
      const edge = after.get(cursor);
      if (!edge) break;
      ordered.push(edge);
      cursor = edge.oneway === "reverse" ? edge.from : edge.to;
    }
    if (ordered.length !== pieces.length || cursor !== startNodeId) continue;
    const points = ordered.map((edge) =>
      edge.oneway === "reverse" ? edge.points.at(-1)! : edge.points[0]!,
    );
    let area = 0;
    let length = 0;
    points.forEach((a, index) => {
      const b = points[(index + 1) % points.length]!;
      area += a.x * b.z - b.x * a.z;
      length += Math.hypot(b.x - a.x, b.z - a.z);
    });
    // Isoperimetric ratio: 1 for a circle, 0.79 for a square.
    if ((Math.PI * 2 * Math.abs(area)) / (length * length) < 0.82) continue;
    const mean = (pick: (point: { x: number; y: number; z: number }) => number) =>
      points.reduce((sum, point) => sum + pick(point), 0) / points.length;
    const center = { x: mean((p) => p.x), z: mean((p) => p.z) };
    const reach = points.map((p) => Math.hypot(p.x - center.x, p.z - center.z));
    if (Math.max(...reach) > 70) continue;
    rings.push({
      id,
      edgeIds: ordered.map((edge) => edge.id),
      nodeIds: ordered.map((edge) => (edge.oneway === "reverse" ? edge.to : edge.from)),
      center,
      y: mean((p) => p.y),
      radius: Math.min(...reach),
      length,
      direction: area > 0 ? "clockwise" : "counterclockwise",
      oneWay: true,
    });
  }
  return rings;
}
