import type { BoundsXZ, NavData, Vec2, Vec3 } from "../../contracts";

/**
 * W11 pedestrian navigation is deliberately local. `NavData` is the contract
 * shape shipped inside a `WorldChunk`; a worker never reaches for the full city
 * road graph. The builder below indexes one injected walk graph, validates it and
 * answers nearest-node and shortest-path queries inside that bounded set.
 */
export class LocalNavError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalNavError";
  }
}

export interface LocalNavNode {
  readonly id: string;
  readonly position: Vec3;
}

export interface LocalNavEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly length: number;
  readonly crossing?: boolean;
}

export interface LocalNavOptions {
  /** Refuse absurd inputs instead of turning a typo into a city-sized graph. */
  readonly maxNodes?: number;
  readonly maxLinks?: number;
}

export interface LocalNavGraph {
  readonly nodes: ReadonlyMap<string, LocalNavNode>;
  readonly edges: readonly LocalNavEdge[];
  readonly bounds: BoundsXZ;
  readonly nodeCount: number;
  readonly linkCount: number;
  /** Neighbours in deterministic id order. */
  neighbours(nodeId: string): readonly LocalNavEdge[];
  nearest(position: Vec2, maxDistance?: number): LocalNavNode | undefined;
  /** Shortest node-id path, including both endpoints. */
  findPath(fromId: string, toId: string): readonly string[] | undefined;
  /** One hop selected by a caller-supplied deterministic random source. */
  randomWalkNode(nodeId: string, random: () => number): string;
  /**
   * Node ids of a walk that carries on along the street: it keeps its heading
   * where it can, never turns on its heel and ends early at a dead end.
   */
  stroll(
    nodeId: string,
    hops: number,
    random: () => number,
    options?: { readonly heading?: number; readonly end?: (nodeId: string) => boolean },
  ): readonly string[];
  nodePosition(nodeId: string): Vec3 | undefined;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkPosition(value: unknown, label: string): void {
  if (!value || typeof value !== "object") throw new LocalNavError(`${label} must be an object`);
  const point = value as Partial<Vec3>;
  if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y) || !isFiniteNumber(point.z)) {
    throw new LocalNavError(`${label} needs finite x, y and z`);
  }
}

interface QueuedNode {
  readonly id: string;
  readonly priority: number;
}

/** Small binary heap; the local graphs are hundreds of nodes, never the city. */
class MinHeap {
  private readonly items: QueuedNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: QueuedNode): void {
    const items = this.items;
    items.push(item);
    let index = items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const current = items[index];
      const above = items[parent];
      if (!current || !above || above.priority <= current.priority) break;
      items[index] = above;
      items[parent] = current;
      index = parent;
    }
  }

  pop(): QueuedNode | undefined {
    const items = this.items;
    const first = items[0];
    const last = items.pop();
    if (!first || !last || items.length === 0) return first;
    items[0] = last;
    let index = 0;
    for (;;) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;
      const candidate = items[smallest];
      const leftItem = items[left];
      const rightItem = items[right];
      if (leftItem && candidate && leftItem.priority < candidate.priority) smallest = left;
      const smallestItem = items[smallest];
      if (rightItem && smallestItem && rightItem.priority < smallestItem.priority) smallest = right;
      if (smallest === index) break;
      const current = items[index];
      const next = items[smallest];
      if (!current || !next) break;
      items[index] = next;
      items[smallest] = current;
      index = smallest;
    }
    return first;
  }
}

function edgeId(from: string, to: string): string {
  return from < to ? `${from}~${to}` : `${to}~${from}`;
}

/**
 * Indexes injected `NavData`. Links are undirected walk connections; callers
 * that need one-way sidewalks can model that with separate node ids.
 */
export function createLocalNavGraph(data: NavData, options: LocalNavOptions = {}): LocalNavGraph {
  if (!data || typeof data !== "object") throw new LocalNavError("NavData must be an object");
  if (!Array.isArray(data.nodes)) throw new LocalNavError("NavData.nodes must be an array");
  if (!Array.isArray(data.links)) throw new LocalNavError("NavData.links must be an array");
  const maxNodes = options.maxNodes ?? 4096;
  const maxLinks = options.maxLinks ?? 16384;
  if (data.nodes.length > maxNodes) {
    throw new LocalNavError(`NavData has ${data.nodes.length} nodes, limit is ${maxNodes}`);
  }
  if (data.links.length > maxLinks) {
    throw new LocalNavError(`NavData has ${data.links.length} links, limit is ${maxLinks}`);
  }

  const nodes = new Map<string, LocalNavNode>();
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const [index, node] of data.nodes.entries()) {
    if (!node || typeof node !== "object") {
      throw new LocalNavError(`NavData node ${index} must be an object`);
    }
    if (typeof node.id !== "string" || node.id.length === 0) {
      throw new LocalNavError(`NavData node ${index} needs a non-empty id`);
    }
    if (nodes.has(node.id)) throw new LocalNavError(`Duplicate nav node id ${node.id}`);
    checkPosition(node.position, `NavData node ${node.id}`);
    const position: Vec3 = { x: node.position.x, y: node.position.y, z: node.position.z };
    nodes.set(node.id, { id: node.id, position });
    minX = Math.min(minX, position.x);
    minZ = Math.min(minZ, position.z);
    maxX = Math.max(maxX, position.x);
    maxZ = Math.max(maxZ, position.z);
  }

  const edges: LocalNavEdge[] = [];
  const adjacency = new Map<string, LocalNavEdge[]>();
  const seen = new Set<string>();
  for (const [index, link] of data.links.entries()) {
    if (!link || typeof link !== "object") {
      throw new LocalNavError(`NavData link ${index} must be an object`);
    }
    if (typeof link.from !== "string" || !nodes.has(link.from)) {
      throw new LocalNavError(`NavData link ${index} starts at unknown node ${String(link.from)}`);
    }
    if (typeof link.to !== "string" || !nodes.has(link.to)) {
      throw new LocalNavError(`NavData link ${index} ends at unknown node ${String(link.to)}`);
    }
    if (link.from === link.to) continue;
    const id = edgeId(link.from, link.to);
    if (seen.has(id)) continue;
    seen.add(id);
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    if (!from || !to) continue;
    const length = Math.hypot(to.position.x - from.position.x, to.position.z - from.position.z);
    if (length < 1e-3) continue;
    const edge: LocalNavEdge = {
      id,
      from: link.from,
      to: link.to,
      length,
      ...(link.crossing ? { crossing: true } : {}),
    };
    edges.push(edge);
    const fromList = adjacency.get(link.from);
    if (fromList) fromList.push(edge);
    else adjacency.set(link.from, [edge]);
    const toList = adjacency.get(link.to);
    if (toList) toList.push(edge);
    else adjacency.set(link.to, [edge]);
  }
  for (const list of adjacency.values()) {
    list.sort((a, b) => a.id.localeCompare(b.id));
  }
  edges.sort((a, b) => a.id.localeCompare(b.id));

  const bounds: BoundsXZ = nodes.size
    ? { minX, minZ, maxX, maxZ }
    : { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };

  const neighbours = (nodeId: string): readonly LocalNavEdge[] => adjacency.get(nodeId) ?? [];

  return {
    nodes,
    edges,
    bounds,
    nodeCount: nodes.size,
    linkCount: edges.length,
    neighbours,
    nearest(position, maxDistance = Number.POSITIVE_INFINITY) {
      let best: LocalNavNode | undefined;
      let bestDistance = maxDistance;
      for (const node of nodes.values()) {
        const distance = Math.hypot(node.position.x - position.x, node.position.z - position.z);
        if (distance > bestDistance) continue;
        if (!best || distance < bestDistance || (distance === bestDistance && node.id < best.id)) {
          best = node;
          bestDistance = distance;
        }
      }
      return best;
    },
    findPath(fromId, toId) {
      if (fromId === toId) return nodes.has(fromId) ? [fromId] : undefined;
      if (!nodes.has(fromId) || !nodes.has(toId)) return undefined;
      const distances = new Map<string, number>([[fromId, 0]]);
      const previous = new Map<string, string>();
      const settled = new Set<string>();
      const heap = new MinHeap();
      heap.push({ id: fromId, priority: 0 });
      while (heap.size > 0) {
        const current = heap.pop();
        if (!current) break;
        if (settled.has(current.id)) continue;
        settled.add(current.id);
        if (current.id === toId) break;
        const base = distances.get(current.id) ?? Number.POSITIVE_INFINITY;
        for (const edge of neighbours(current.id)) {
          const next = edge.from === current.id ? edge.to : edge.from;
          if (settled.has(next)) continue;
          const cost = base + edge.length;
          const known = distances.get(next);
          if (known !== undefined && known <= cost) continue;
          distances.set(next, cost);
          previous.set(next, current.id);
          heap.push({ id: next, priority: cost });
        }
      }
      if (!distances.has(toId)) return undefined;
      const path: string[] = [];
      let cursor: string | undefined = toId;
      let guard = 0;
      while (cursor !== undefined && guard <= nodes.size) {
        path.push(cursor);
        if (cursor === fromId) break;
        cursor = previous.get(cursor);
        guard += 1;
      }
      if (path[path.length - 1] !== fromId) return undefined;
      return path.reverse();
    },
    randomWalkNode(nodeId, random) {
      const list = neighbours(nodeId);
      if (list.length === 0) return nodeId;
      const value = Math.min(Math.max(random(), 0), 1 - Number.EPSILON);
      const total = list.reduce((sum, edge) => sum + edge.length, 0);
      let target = value * total;
      for (const edge of list) {
        target -= edge.length;
        if (target <= 0) return edge.from === nodeId ? edge.to : edge.from;
      }
      const last = list[list.length - 1];
      return last && last.from === nodeId ? last.to : (last?.from ?? nodeId);
    },
    stroll(nodeId, hops, random, { heading, end } = {}) {
      const walk = [nodeId];
      const visited = new Set(walk);
      let dx = heading === undefined ? 0 : -Math.sin(heading);
      let dz = heading === undefined ? 0 : -Math.cos(heading);
      for (let hop = 0; hop < hops; hop++) {
        const here = walk[walk.length - 1]!;
        const from = nodes.get(here)!.position;
        const choices = neighbours(here).flatMap((edge) => {
          const id = edge.from === here ? edge.to : edge.from;
          if (id === walk[walk.length - 2]) return [];
          const to = nodes.get(id)!.position;
          const x = (to.x - from.x) / edge.length;
          const z = (to.z - from.z) / edge.length;
          const ahead = 1.05 + x * dx + z * dz;
          const weight = ahead * ahead * (edge.crossing ? 0.35 : 1) * (visited.has(id) ? 0.1 : 1);
          return [{ id, x, z, weight }];
        });
        let target = random() * choices.reduce((sum, { weight }) => sum + weight, 0);
        const next = choices.find(({ weight }) => (target -= weight) <= 0) ?? choices.at(-1);
        if (!next) break;
        walk.push(next.id);
        visited.add(next.id);
        dx = next.x;
        dz = next.z;
        if (end?.(next.id)) break;
      }
      return walk;
    },
    nodePosition: (nodeId) => nodes.get(nodeId)?.position,
  };
}
