import type { RoadEdge, RoadGraph, RoadGraphData, RoadNode, Vec2 } from "../contracts";

/**
 * Small read-only `RoadGraph` used by the W13 demo and tests.
 *
 * The authoritative graph is built by the world pipeline and injected into the
 * UI; this helper only exists so the UI has a deterministic local fixture and
 * does not depend on another worker's internals.
 */
class SimpleRoadGraph implements RoadGraph {
  readonly nodes: ReadonlyMap<string, RoadNode>;
  readonly edges: ReadonlyMap<string, RoadEdge>;
  readonly junctions: RoadGraph["junctions"];
  readonly trafficLights: RoadGraph["trafficLights"];
  readonly #outgoing: ReadonlyMap<string, readonly RoadEdge[]>;
  readonly #orderedNodes: readonly RoadNode[];

  constructor(data: RoadGraphData) {
    this.nodes = new Map(data.nodes.map((node) => [node.id, node] as const));
    this.edges = new Map(data.edges.map((edge) => [edge.id, edge] as const));
    this.junctions = new Map(data.junctions.map((junction) => [junction.id, junction] as const));
    this.trafficLights = new Map(data.trafficLights.map((light) => [light.id, light] as const));
    this.#orderedNodes = [...data.nodes];

    const outgoing = new Map<string, RoadEdge[]>();
    const push = (nodeId: string, edge: RoadEdge) => {
      const list = outgoing.get(nodeId);
      if (list) list.push(edge);
      else outgoing.set(nodeId, [edge]);
    };
    for (const edge of data.edges) {
      if (edge.oneway !== "reverse") push(edge.from, edge);
      if (edge.oneway !== "forward") push(edge.to, edge);
    }
    for (const list of outgoing.values()) list.sort((a, b) => a.id.localeCompare(b.id));
    this.#outgoing = outgoing;
  }

  outgoing(nodeId: string): readonly RoadEdge[] {
    return this.#outgoing.get(nodeId) ?? [];
  }

  nearestNode(point: Vec2, maxDistance = Number.POSITIVE_INFINITY): RoadNode | undefined {
    let best: RoadNode | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const node of this.#orderedNodes) {
      const dx = node.position.x - point.x;
      const dz = node.position.z - point.z;
      const distance = Math.hypot(dx, dz);
      if (distance > maxDistance) continue;
      if (!best || distance < bestDistance || (distance === bestDistance && node.id < best.id)) {
        best = node;
        bestDistance = distance;
      }
    }
    return best;
  }
}

export function createRoadGraph(data: RoadGraphData): RoadGraph {
  return new SimpleRoadGraph(data);
}
