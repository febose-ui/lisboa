import type {
  RoadClass,
  RoadEdge,
  RoadGraph,
  RoadGraphData,
  RoadNode,
  TravelDirection,
  Vec2,
  Vec3,
} from "../contracts";

const CLASSES: readonly RoadClass[] = [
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
];
const DIRECTIONS: readonly TravelDirection[] = ["both", "forward", "reverse"];
const BRIDGE = 1;
const TUNNEL = 2;
/** Work on the main thread is cut into slices this long, in milliseconds. */
const SLICE_MS = 5;

/**
 * The city's road graph as flat arrays. Handing over 234,000 edges as objects
 * would block the receiving thread for as long as parsing them does.
 */
export interface PackedRoadGraph {
  /** Ids and names joined by line breaks. */
  readonly nodeIds: string;
  readonly edgeIds: string;
  readonly names: string;
  /** x, y, z per node. */
  readonly positions: Float64Array;
  /** from, to, name (0 is none), first point, class, oneway, flags, lanes, speed, layer. */
  readonly edges: Float64Array;
  /** x, y, z per point; each edge runs up to the first point of the next. */
  readonly points: Float64Array;
  /** Edges leaving node n are `outgoing[starts[n]..starts[n + 1]]`, ordered by id. */
  readonly starts: Uint32Array;
  readonly outgoing: Uint32Array;
  readonly junctions: RoadGraphData["junctions"];
  readonly trafficLights: RoadGraphData["trafficLights"];
}

const EDGE_FIELDS = 10;

export function packRoadGraph(data: RoadGraphData): PackedRoadGraph {
  const { nodes, edges } = data;
  const nodeIndex = new Map<string, number>();
  const positions = new Float64Array(nodes.length * 3);
  const nodeIds = new Array<string>(nodes.length);
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!;
    nodeIndex.set(node.id, index);
    nodeIds[index] = node.id;
    const at = index * 3;
    positions[at] = node.position.x;
    positions[at + 1] = node.position.y;
    positions[at + 2] = node.position.z;
  }

  const names = new Map<string, number>([["", 0]]);
  const packed = new Float64Array(edges.length * EDGE_FIELDS);
  let pointCount = 0;
  for (const edge of edges) pointCount += edge.points.length;
  const points = new Float64Array(pointCount * 3);
  const edgeIds = new Array<string>(edges.length);
  let point = 0;
  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index]!;
    edgeIds[index] = edge.id;
    const name = edge.name ?? "";
    let nameIndex = names.get(name);
    if (nameIndex === undefined) names.set(name, (nameIndex = names.size));
    const at = index * EDGE_FIELDS;
    packed[at] = nodeIndex.get(edge.from)!;
    packed[at + 1] = nodeIndex.get(edge.to)!;
    packed[at + 2] = nameIndex;
    packed[at + 3] = point;
    packed[at + 4] = CLASSES.indexOf(edge.class);
    packed[at + 5] = DIRECTIONS.indexOf(edge.oneway);
    packed[at + 6] = (edge.bridge ? BRIDGE : 0) + (edge.tunnel ? TUNNEL : 0);
    packed[at + 7] = edge.lanes;
    packed[at + 8] = edge.speedKph;
    packed[at + 9] = edge.layer;
    // Only the end points carry a surveyed height; the rest may leave it out.
    for (const { x, y, z } of edge.points) {
      points[point * 3] = x;
      points[point * 3 + 1] = y ?? NaN;
      points[point * 3 + 2] = z;
      point += 1;
    }
  }

  const order = new Array<number>(edges.length);
  for (let index = 0; index < edges.length; index += 1) order[index] = index;
  order.sort((a, b) => (edges[a]!.id < edges[b]!.id ? -1 : 1));
  const leaving: number[][] = new Array(nodes.length);
  for (let index = 0; index < nodes.length; index += 1) leaving[index] = [];
  for (const index of order) {
    const { from, to, oneway } = edges[index]!;
    if (oneway !== "reverse") leaving[nodeIndex.get(from)!]!.push(index);
    if (oneway !== "forward") leaving[nodeIndex.get(to)!]!.push(index);
  }
  const starts = new Uint32Array(nodes.length + 1);
  let outgoingCount = 0;
  for (let index = 0; index < nodes.length; index += 1) {
    outgoingCount += leaving[index]!.length;
    starts[index + 1] = outgoingCount;
  }
  const outgoing = new Uint32Array(outgoingCount);
  let cursor = 0;
  for (const list of leaving) {
    for (const edge of list) outgoing[cursor++] = edge;
  }
  return {
    nodeIds: nodeIds.join("\n"),
    edgeIds: edgeIds.join("\n"),
    names: [...names.keys()].map((name) => name.replaceAll("\n", " ")).join("\n"),
    positions,
    edges: packed,
    points,
    starts,
    outgoing,
    junctions: data.junctions,
    trafficLights: data.trafficLights,
  };
}

/** Buffers to move rather than copy between threads. */
export function packedBuffers(packed: PackedRoadGraph): ArrayBuffer[] {
  const { positions, edges, points, starts, outgoing } = packed;
  return [positions, edges, points, starts, outgoing].map(({ buffer }) => buffer as ArrayBuffer);
}

const GRAPH_MAGIC = [0x4c, 0x53, 0x42, 0x47];
const GRAPH_VERSION = 1;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Binary form of a packed graph. The map worker decodes this straight into
 * typed arrays instead of parsing the 175 MB JSON graph on every map open.
 */
export function encodePackedRoadGraph(packed: PackedRoadGraph): Uint8Array {
  const nodeIds = encoder.encode(packed.nodeIds);
  const edgeIds = encoder.encode(packed.edgeIds);
  const names = encoder.encode(packed.names);
  const junctions = encoder.encode(JSON.stringify(packed.junctions));
  const trafficLights = encoder.encode(JSON.stringify(packed.trafficLights));
  const sections = [
    nodeIds,
    edgeIds,
    names,
    junctions,
    trafficLights,
    new Uint8Array(
      packed.positions.buffer,
      packed.positions.byteOffset,
      packed.positions.byteLength,
    ),
    new Uint8Array(packed.edges.buffer, packed.edges.byteOffset, packed.edges.byteLength),
    new Uint8Array(packed.points.buffer, packed.points.byteOffset, packed.points.byteLength),
    new Uint8Array(packed.starts.buffer, packed.starts.byteOffset, packed.starts.byteLength),
    new Uint8Array(packed.outgoing.buffer, packed.outgoing.byteOffset, packed.outgoing.byteLength),
  ];
  const header = 4 + 4 + 5 * 4 + 10 * 4;
  const bytes = new Uint8Array(header + sections.reduce((sum, part) => sum + part.length, 0));
  bytes.set(GRAPH_MAGIC, 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, GRAPH_VERSION, true);
  view.setUint32(8, packed.positions.length / 3, true);
  view.setUint32(12, packed.edges.length / EDGE_FIELDS, true);
  view.setUint32(16, packed.points.length / 3, true);
  view.setUint32(20, packed.starts.length, true);
  view.setUint32(24, packed.outgoing.length, true);
  let at = 28;
  for (const part of sections) {
    view.setUint32(at, part.length, true);
    at += 4;
  }
  at = header;
  for (const part of sections) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

export function isPackedRoadGraph(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === GRAPH_MAGIC[0] &&
    bytes[1] === GRAPH_MAGIC[1] &&
    bytes[2] === GRAPH_MAGIC[2] &&
    bytes[3] === GRAPH_MAGIC[3]
  );
}

export function decodePackedRoadGraph(bytes: Uint8Array): PackedRoadGraph {
  if (!isPackedRoadGraph(bytes)) throw new Error("Not a packed LISBOA road graph");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== GRAPH_VERSION) throw new Error("Unsupported road graph version");
  const nodeCount = view.getUint32(8, true);
  const edgeCount = view.getUint32(12, true);
  const pointCount = view.getUint32(16, true);
  const startCount = view.getUint32(20, true);
  const outgoingCount = view.getUint32(24, true);
  const lengths = Array.from({ length: 10 }, (_, index) => view.getUint32(28 + index * 4, true));
  const header = 28 + 10 * 4;
  const total = header + lengths.reduce((sum, length) => sum + length, 0);
  if (total !== bytes.byteLength) throw new Error("Packed road graph is truncated");
  const parts: Uint8Array[] = [];
  let at = header;
  for (const length of lengths) {
    parts.push(bytes.subarray(at, at + length));
    at += length;
  }
  const copy = (part: Uint8Array) => part.slice().buffer;
  const positions = new Float64Array(copy(parts[5]!), 0, nodeCount * 3);
  const edges = new Float64Array(copy(parts[6]!), 0, edgeCount * EDGE_FIELDS);
  const points = new Float64Array(copy(parts[7]!), 0, pointCount * 3);
  const starts = new Uint32Array(copy(parts[8]!), 0, startCount);
  const outgoing = new Uint32Array(copy(parts[9]!), 0, outgoingCount);
  return {
    nodeIds: decoder.decode(parts[0]!),
    edgeIds: decoder.decode(parts[1]!),
    names: decoder.decode(parts[2]!),
    positions,
    edges,
    points,
    starts,
    outgoing,
    junctions: JSON.parse(decoder.decode(parts[3]!)) as RoadGraphData["junctions"],
    trafficLights: JSON.parse(decoder.decode(parts[4]!)) as RoadGraphData["trafficLights"],
  };
}

const SLOW_FRAME_MS = 50;

/** Lets a frame through between slices of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function unpackRoadGraph(
  packed: PackedRoadGraph,
  {
    pause = breathe,
    supplement,
    signal,
  }: {
    pause?: () => Promise<void>;
    supplement?: Pick<RoadGraphData, "nodes" | "edges">;
    signal?: AbortSignal;
  } = {},
): Promise<RoadGraph> {
  signal?.throwIfAborted();
  let sliceEnds = performance.now() + SLICE_MS;
  const rest = async () => {
    const paused = performance.now();
    await pause();
    signal?.throwIfAborted();
    const now = performance.now();
    // Where frames are slow, one short slice per frame would take minutes, so a
    // slice may last half as long as the frame it waited for.
    sliceEnds = now + (now - paused > SLOW_FRAME_MS ? (now - paused) / 2 : SLICE_MS);
  };
  const due = (index: number) => index % 256 === 0 && performance.now() > sliceEnds;

  const { positions, points, starts, outgoing } = packed;
  const packedEdges = packed.edges;
  const nodeCount = positions.length / 3;
  const edgeCount = packedEdges.length / EDGE_FIELDS;
  const nodeText = packed.nodeIds;
  const nodeIds = new Array<string>(nodeCount);
  let nodeOffset = 0;
  const nodes = new Map<string, RoadNode>();
  for (let index = 0; index < nodeCount; index += 1) {
    if (due(index)) await rest();
    const end = nodeOffset < nodeText.length ? nodeText.indexOf("\n", nodeOffset) : -1;
    const id = nodeText.slice(nodeOffset, end < 0 ? nodeText.length : end);
    nodeOffset = end < 0 ? nodeText.length : end + 1;
    const at = index * 3;
    const node = {
      id,
      position: { x: positions[at]!, y: positions[at + 1]!, z: positions[at + 2]! },
    };
    nodeIds[index] = id;
    nodes.set(id, node);
  }
  await rest();
  const names = packed.names.split("\n");
  const edgeText = packed.edgeIds;
  let edgeOffset = 0;
  const edges = new Map<string, RoadEdge>();
  const pointCount = points.length / 3;
  for (let index = 0; index < edgeCount; index += 1) {
    if (due(index)) await rest();
    const end = edgeText.indexOf("\n", edgeOffset);
    const id = edgeText.slice(edgeOffset, end < 0 ? edgeText.length : end);
    edgeOffset = end < 0 ? edgeText.length : end + 1;
    const at = index * EDGE_FIELDS;
    const first = packedEdges[at + 3]!;
    const last = index + 1 < edgeCount ? packedEdges[at + EDGE_FIELDS + 3]! : pointCount;
    const line = new Array<Vec3>(last - first);
    for (let point = first; point < last; point += 1) {
      line[point - first] = {
        x: points[point * 3]!,
        y: points[point * 3 + 1]!,
        z: points[point * 3 + 2]!,
      };
    }
    const name = names[packedEdges[at + 2]!];
    const flags = packedEdges[at + 6]!;
    const edge: RoadEdge = {
      id,
      from: nodeIds[packedEdges[at]!]!,
      to: nodeIds[packedEdges[at + 1]!]!,
      points: line,
      class: CLASSES[packedEdges[at + 4]!]!,
      oneway: DIRECTIONS[packedEdges[at + 5]!]!,
      bridge: (flags & BRIDGE) !== 0,
      tunnel: (flags & TUNNEL) !== 0,
      lanes: packedEdges[at + 7]!,
      speedKph: packedEdges[at + 8]!,
      layer: packedEdges[at + 9]!,
      ...(name ? { name } : {}),
    };
    edges.set(edge.id, edge);
  }
  await rest();
  const extra = new Map<string, RoadEdge[]>();
  if (supplement) {
    for (const node of supplement.nodes) {
      if (nodes.has(node.id)) throw Error(`Duplicate map node ${node.id}`);
      nodes.set(node.id, node);
    }
    const add = (id: string, edge: RoadEdge) => {
      const list = extra.get(id) ?? [];
      list.push(edge);
      extra.set(id, list);
    };
    for (const edge of supplement.edges) {
      if (edges.has(edge.id) || !nodes.has(edge.from) || !nodes.has(edge.to))
        throw Error(`Invalid map edge ${edge.id}`);
      edges.set(edge.id, edge);
      if (edge.oneway !== "reverse") add(edge.from, edge);
      if (edge.oneway !== "forward") add(edge.to, edge);
    }
  }
  let nodeIndex: Map<string, number> | undefined;
  let edgeList: RoadEdge[] | undefined;

  return {
    nodes,
    edges,
    junctions: new Map(packed.junctions.map((junction) => [junction.id, junction])),
    trafficLights: new Map(packed.trafficLights.map((light) => [light.id, light])),
    outgoing(id) {
      if (!nodeIndex) {
        nodeIndex = new Map<string, number>();
        let index = 0;
        for (const nodeId of nodes.keys()) {
          if (index === nodeCount) break;
          nodeIndex.set(nodeId, index++);
        }
      }
      const index = nodeIndex.get(id);
      const added = extra.get(id);
      if (index === undefined && !added) return [];
      edgeList ??= Array.from(edges.values());
      const result =
        index === undefined
          ? []
          : Array.from(
              outgoing.subarray(starts[index]!, starts[index + 1]!),
              (edge) => edgeList![edge]!,
            );
      if (added) {
        result.push(...added);
        result.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      }
      return result;
    },
    nearestNode(point: Vec2, maxDistance = Infinity) {
      let best: RoadNode | undefined;
      let nearest = maxDistance;
      for (const node of nodes.values()) {
        const distance = Math.hypot(node.position.x - point.x, node.position.z - point.z);
        if (distance > nearest || (best && distance === nearest && node.id > best.id)) continue;
        best = node;
        nearest = distance;
      }
      return best;
    },
  };
}
