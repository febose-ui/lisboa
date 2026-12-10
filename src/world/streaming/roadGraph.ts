import {
  CHUNK_SIZE,
  chunkBounds,
  chunkIdAt,
  type ChunkId,
  type GeoRoad,
  type NormalizedWorldData,
  type RoadEdge,
  type RoadGraphData,
  type RoadJunction,
  type RoadNode,
  type TrafficLight,
  type Vec2,
  type Vec3,
} from "../../contracts";
import { sampleGrid } from "./height";

const BOUNDARY_EPSILON = 1e-6;

interface EdgeSource {
  readonly road: GeoRoad;
  readonly roundabout: boolean;
  readonly trafficSignals: boolean;
}

export interface BuiltRoadGraph {
  readonly data: RoadGraphData;
  readonly edgesByChunk: ReadonlyMap<ChunkId, readonly RoadEdge[]>;
  readonly nodesById: ReadonlyMap<string, RoadNode>;
  /** Nodes created where a way crosses a tile boundary, shared by both tiles. */
  readonly seamNodeIds: readonly string[];
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function nodeKey(base: string, layer: number): string {
  return `n:${base}@${layer}`;
}

function seamKey(road: GeoRoad, point: Vec2, layer: number): string {
  return `seam:${road.id}:${round(point.x).toFixed(3)}:${round(point.z).toFixed(3)}@${layer}`;
}

function gridCrossings(a0: number, a1: number): number[] {
  if (a0 === a1) return [];
  const low = Math.min(a0, a1);
  const high = Math.max(a0, a1);
  const first = Math.ceil(low / CHUNK_SIZE);
  const last = Math.floor(high / CHUNK_SIZE);
  const crossings: number[] = [];
  for (let index = first; index <= last; index += 1) {
    const boundary = index * CHUNK_SIZE;
    const t = (boundary - a0) / (a1 - a0);
    if (t > BOUNDARY_EPSILON && t < 1 - BOUNDARY_EPSILON) crossings.push(t);
  }
  return crossings;
}

function segmentBreaks(from: Vec2, to: Vec2): number[] {
  const breaks = [0, 1, ...gridCrossings(from.x, to.x), ...gridCrossings(from.z, to.z)];
  breaks.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const value of breaks) {
    const previous = unique[unique.length - 1];
    if (previous === undefined || value - previous > 1e-9) unique.push(value);
  }
  return unique;
}

function lerp(from: Vec2, to: Vec2, t: number): Vec2 {
  return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
}

function elevation(data: NormalizedWorldData, point: Vec2): number {
  return sampleGrid(data.heightmap, point.x, point.z) ?? 0;
}

/**
 * Splits every way at tile boundaries and builds a serialized graph that keeps a
 * single shared node at each seam. Nodes are layer-qualified, so a bridge never
 * merges into the road underneath it.
 */
export function buildRoadGraph(data: NormalizedWorldData): BuiltRoadGraph {
  const nodesById = new Map<string, RoadNode>();
  const edgesById = new Map<string, RoadEdge>();
  const edgeSources = new Map<string, EdgeSource>();
  const edgesByChunk = new Map<ChunkId, RoadEdge[]>();
  const seamNodeIds = new Set<string>();

  const registerNode = (id: string, point: Vec2) => {
    if (nodesById.has(id)) return;
    nodesById.set(id, { id, position: { x: point.x, y: elevation(data, point), z: point.z } });
  };

  for (const road of data.roads) {
    const points = road.points;
    if (points.length < 2) continue;
    const roundabout = road.tags["junction"] === "roundabout";
    const trafficSignals =
      road.tags["traffic_signals"] === "yes" || road.tags["highway"] === "traffic_signals";

    for (let segment = 0; segment < points.length - 1; segment += 1) {
      const from = points[segment];
      const to = points[segment + 1];
      if (!from || !to) continue;
      const breaks = segmentBreaks(from, to);
      for (let index = 0; index < breaks.length - 1; index += 1) {
        const t0 = breaks[index];
        const t1 = breaks[index + 1];
        if (t0 === undefined || t1 === undefined) continue;
        const start = lerp(from, to, t0);
        const end = lerp(from, to, t1);
        const midpoint = lerp(from, to, (t0 + t1) / 2);
        if (Math.hypot(end.x - start.x, end.z - start.z) < 1e-9) continue;

        const startBase = road.nodeIds[segment] ?? `${road.id}:${segment}`;
        const endBase = road.nodeIds[segment + 1] ?? `${road.id}:${segment + 1}`;
        const startId =
          t0 <= BOUNDARY_EPSILON
            ? nodeKey(startBase, road.layer)
            : seamKey(road, start, road.layer);
        const endId =
          t1 >= 1 - BOUNDARY_EPSILON
            ? nodeKey(endBase, road.layer)
            : seamKey(road, end, road.layer);
        if (startId.startsWith("seam:")) seamNodeIds.add(startId);
        if (endId.startsWith("seam:")) seamNodeIds.add(endId);
        registerNode(startId, start);
        registerNode(endId, end);

        const startPoint: Vec3 = {
          x: start.x,
          y: elevation(data, start),
          z: start.z,
        };
        const endPoint: Vec3 = { x: end.x, y: elevation(data, end), z: end.z };
        const id = `${road.id}#${segment}.${index}`;
        const edge: RoadEdge = {
          id,
          from: startId,
          to: endId,
          points: [startPoint, endPoint],
          class: road.class,
          lanes: road.lanes,
          oneway: road.oneway,
          speedKph: road.speedKph,
          layer: road.layer,
          bridge: road.bridge,
          tunnel: road.tunnel,
          ...(road.tags["name"] ? { name: road.tags["name"] } : {}),
        };
        edgesById.set(id, edge);
        edgeSources.set(id, { road, roundabout, trafficSignals });
        const tileId = chunkIdAt(midpoint);
        const bucket = edgesByChunk.get(tileId);
        if (bucket) bucket.push(edge);
        else edgesByChunk.set(tileId, [edge]);
      }
    }
  }

  const incident = new Map<string, RoadEdge[]>();
  for (const edge of edgesById.values()) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = incident.get(nodeId);
      if (list) list.push(edge);
      else incident.set(nodeId, [edge]);
    }
  }

  const junctions: RoadJunction[] = [];
  for (const [nodeId, edges] of incident) {
    const roundabout = edges.some((edge) => edgeSources.get(edge.id)?.roundabout);
    if (edges.length < 3 && !roundabout) continue;
    junctions.push({
      id: `j:${nodeId}`,
      nodeIds: [nodeId],
      kind: roundabout ? "roundabout" : "intersection",
      trafficLightIds: edges.some((edge) => edgeSources.get(edge.id)?.trafficSignals)
        ? [`tl:${nodeId}`]
        : [],
    });
  }

  const trafficLights: TrafficLight[] = [];
  for (const [nodeId, edges] of incident) {
    if (!edges.some((edge) => edgeSources.get(edge.id)?.trafficSignals)) continue;
    trafficLights.push({
      id: `tl:${nodeId}`,
      nodeId,
      controlledEdgeIds: edges.map((edge) => edge.id).sort(),
    });
  }

  const nodes = [...nodesById.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const edges = [...edgesById.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  junctions.sort((a, b) => (a.id < b.id ? -1 : 1));
  trafficLights.sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const bucket of edgesByChunk.values()) bucket.sort((a, b) => (a.id < b.id ? -1 : 1));

  return {
    data: { nodes, edges, junctions, trafficLights },
    edgesByChunk,
    nodesById,
    seamNodeIds: [...seamNodeIds].sort(),
  };
}

/** JSON serialization of RoadGraphData. W04 consumes this, not builder internals. */
export function serializeRoadGraph(data: RoadGraphData): string {
  const ordered: RoadGraphData = {
    nodes: [...data.nodes].sort((a, b) => (a.id < b.id ? -1 : 1)),
    edges: [...data.edges].sort((a, b) => (a.id < b.id ? -1 : 1)),
    junctions: [...data.junctions].sort((a, b) => (a.id < b.id ? -1 : 1)),
    trafficLights: [...data.trafficLights].sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function parseRoadGraphData(text: string): RoadGraphData {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object") throw new Error("Road graph must be an object");
  const candidate = value as Partial<RoadGraphData>;
  if (!Array.isArray(candidate.nodes)) throw new Error("Road graph nodes are missing");
  if (!Array.isArray(candidate.edges)) throw new Error("Road graph edges are missing");
  if (!Array.isArray(candidate.junctions)) throw new Error("Road graph junctions are missing");
  if (!Array.isArray(candidate.trafficLights)) {
    throw new Error("Road graph traffic lights are missing");
  }
  return {
    nodes: candidate.nodes,
    edges: candidate.edges,
    junctions: candidate.junctions,
    trafficLights: candidate.trafficLights,
  };
}

/** Convenience helper for tests and tools: builds and serializes in one call. */
export function serializeBuiltRoadGraph(data: NormalizedWorldData): {
  readonly graph: BuiltRoadGraph;
  readonly text: string;
} {
  const graph = buildRoadGraph(data);
  return { graph, text: serializeRoadGraph(graph.data) };
}

export function tileBoundsForPoint(point: Vec2) {
  return chunkBounds(Math.floor(point.x / CHUNK_SIZE), Math.floor(point.z / CHUNK_SIZE));
}
