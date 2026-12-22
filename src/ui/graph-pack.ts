import type {
  RoadClass,
  RoadEdge,
  RoadGraph,
  RoadGraphData,
  RoadNode,
  TravelDirection,
  Vec2,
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
  const nodeIndex = new Map(nodes.map(({ id }, index) => [id, index]));
  const positions = new Float64Array(nodes.length * 3);
  nodes.forEach(({ position: { x, y, z } }, index) => positions.set([x, y, z], index * 3));

  const names = new Map<string, number>([["", 0]]);
  const packed = new Float64Array(edges.length * EDGE_FIELDS);
  const points = new Float64Array(edges.reduce((sum, edge) => sum + edge.points.length * 3, 0));
  let point = 0;
  edges.forEach((edge, index) => {
    const name = edge.name ?? "";
    let nameIndex = names.get(name);
    if (nameIndex === undefined) names.set(name, (nameIndex = names.size));
    packed.set(
      [
        nodeIndex.get(edge.from)!,
        nodeIndex.get(edge.to)!,
        nameIndex,
        point,
        CLASSES.indexOf(edge.class),
        DIRECTIONS.indexOf(edge.oneway),
        (edge.bridge ? BRIDGE : 0) + (edge.tunnel ? TUNNEL : 0),
        edge.lanes,
        edge.speedKph,
        edge.layer,
      ],
      index * EDGE_FIELDS,
    );
    // Only the end points carry a surveyed height; the rest may leave it out.
    for (const { x, y, z } of edge.points) points.set([x, y ?? NaN, z], 3 * point++);
  });

  const order = edges.map((_, index) => index);
  order.sort((a, b) => (edges[a]!.id < edges[b]!.id ? -1 : 1));
  const leaving: number[][] = nodes.map(() => []);
  for (const index of order) {
    const { from, to, oneway } = edges[index]!;
    if (oneway !== "reverse") leaving[nodeIndex.get(from)!]!.push(index);
    if (oneway !== "forward") leaving[nodeIndex.get(to)!]!.push(index);
  }
  const starts = new Uint32Array(nodes.length + 1);
  leaving.forEach((list, index) => (starts[index + 1] = starts[index]! + list.length));
  return {
    nodeIds: nodes.map(({ id }) => id).join("\n"),
    edgeIds: edges.map(({ id }) => id).join("\n"),
    names: [...names.keys()].map((name) => name.replaceAll("\n", " ")).join("\n"),
    positions,
    edges: packed,
    points,
    starts,
    outgoing: Uint32Array.from(leaving.flat()),
    junctions: data.junctions,
    trafficLights: data.trafficLights,
  };
}

/** Buffers to move rather than copy between threads. */
export function packedBuffers(packed: PackedRoadGraph): ArrayBuffer[] {
  const { positions, edges, points, starts, outgoing } = packed;
  return [positions, edges, points, starts, outgoing].map(({ buffer }) => buffer as ArrayBuffer);
}

const SLOW_FRAME_MS = 50;

/** Lets a frame through between slices of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function unpackRoadGraph(
  packed: PackedRoadGraph,
  pause: () => Promise<void> = breathe,
): Promise<RoadGraph> {
  let sliceEnds = performance.now() + SLICE_MS;
  const rest = async () => {
    const paused = performance.now();
    await pause();
    const now = performance.now();
    // Where frames are slow, one short slice per frame would take minutes, so a
    // slice may last half as long as the frame it waited for.
    sliceEnds = now + (now - paused > SLOW_FRAME_MS ? (now - paused) / 2 : SLICE_MS);
  };
  const due = (index: number) => index % 256 === 0 && performance.now() > sliceEnds;

  const nodeIds = packed.nodeIds ? packed.nodeIds.split("\n") : [];
  await rest();
  const edgeIds = packed.edgeIds ? packed.edgeIds.split("\n") : [];
  await rest();
  const names = packed.names.split("\n");
  const { positions, points, starts, outgoing } = packed;
  const nodes = new Map<string, RoadNode>();
  const nodeIndex = new Map<string, number>();
  const nodeList: RoadNode[] = [];
  for (let index = 0; index < nodeIds.length; index += 1) {
    if (due(index)) await rest();
    const at = index * 3;
    const node = {
      id: nodeIds[index]!,
      position: { x: positions[at]!, y: positions[at + 1]!, z: positions[at + 2]! },
    };
    nodes.set(node.id, node);
    nodeIndex.set(node.id, index);
    nodeList.push(node);
  }
  const edges = new Map<string, RoadEdge>();
  const edgeList: RoadEdge[] = [];
  const pointCount = points.length / 3;
  for (let index = 0; index < edgeIds.length; index += 1) {
    if (due(index)) await rest();
    const at = index * EDGE_FIELDS;
    const field = (offset: number) => packed.edges[at + offset]!;
    const last = index + 1 < edgeIds.length ? packed.edges[at + EDGE_FIELDS + 3]! : pointCount;
    const line = [];
    for (let point = field(3); point < last; point += 1)
      line.push({ x: points[point * 3]!, y: points[point * 3 + 1]!, z: points[point * 3 + 2]! });
    const name = names[field(2)];
    const edge: RoadEdge = {
      id: edgeIds[index]!,
      from: nodeIds[field(0)]!,
      to: nodeIds[field(1)]!,
      points: line,
      class: CLASSES[field(4)]!,
      oneway: DIRECTIONS[field(5)]!,
      bridge: (field(6) & BRIDGE) !== 0,
      tunnel: (field(6) & TUNNEL) !== 0,
      lanes: field(7),
      speedKph: field(8),
      layer: field(9),
      ...(name ? { name } : {}),
    };
    edges.set(edge.id, edge);
    edgeList.push(edge);
  }
  await rest();

  return {
    nodes,
    edges,
    junctions: new Map(packed.junctions.map((junction) => [junction.id, junction])),
    trafficLights: new Map(packed.trafficLights.map((light) => [light.id, light])),
    outgoing(id) {
      const index = nodeIndex.get(id);
      if (index === undefined) return [];
      return Array.from(
        outgoing.subarray(starts[index]!, starts[index + 1]!),
        (edge) => edgeList[edge]!,
      );
    },
    nearestNode(point: Vec2, maxDistance = Infinity) {
      let best: RoadNode | undefined;
      let nearest = maxDistance;
      for (const node of nodeList) {
        const distance = Math.hypot(node.position.x - point.x, node.position.z - point.z);
        if (distance > nearest || (best && distance === nearest && node.id > best.id)) continue;
        best = node;
        nearest = distance;
      }
      return best;
    },
  };
}
