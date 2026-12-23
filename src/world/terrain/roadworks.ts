import type { ChunkId, RoadEdge, Vec3, WorldChunk } from "../../contracts";
import { preparedHeightGrid, sampleHeight } from "./height-grid";

/**
 * Ground graded to the roads, computed for the whole city by
 * `scripts/build-lisbon-roadworks.mjs`. Every tile and LOD reads the same 5 m
 * lattice, so tile seams, colliders and the terrain sampler all agree.
 */
export interface TileRoadworks {
  /** Change of ground height in centimetres, row-major on the full 5 m lattice. */
  readonly changes: Int16Array;
  /** Finished heights at both ends of each ramp or deck, by position in `chunk.roads`. */
  readonly decks: readonly DeckHeights[];
}

export interface DeckHeights {
  readonly road: number;
  readonly from: number;
  readonly to: number;
}

export interface Roadworks {
  tile(id: ChunkId): TileRoadworks | undefined;
}

const MAGIC = 0x3157524c;
const MAGIC_PAETH = 0x3257524c;
const graded = new WeakSet<WorldChunk>();
const gradedDecks = new WeakSet<RoadEdge>();

/** True when `applyRoadworks` gave this ground road smooth deck heights above the terrain. */
export function isRoadworksDeck(edge: RoadEdge): boolean {
  return gradedDecks.has(edge);
}

/** Marks a road edge as carrying roadworks deck heights (for tests and derived chunks). */
export function markRoadworksDeck<T extends RoadEdge>(edge: T): T {
  gradedDecks.add(edge);
  return edge;
}

class Writer {
  readonly bytes: number[] = [];
  signed(value: number): void {
    let rest = value < 0 ? -value * 2 - 1 : value * 2;
    while (rest > 127) {
      this.bytes.push((rest % 128) | 128);
      rest = Math.floor(rest / 128);
    }
    this.bytes.push(rest);
  }
}

class Reader {
  constructor(
    private readonly bytes: Uint8Array,
    private at: number,
  ) {}
  signed(): number {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = this.bytes[this.at++] ?? 0;
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte > 127);
    return value % 2 ? -(value + 1) / 2 : value / 2;
  }
}

export function encodeRoadworks(
  tiles: readonly (TileRoadworks & { readonly id: ChunkId })[],
): Uint8Array {
  const used = tiles.filter(({ changes, decks }) => decks.length || changes.some(Boolean));
  const bodies = used.map(({ changes, decks }) => {
    const out = new Writer();
    const size = Math.sqrt(changes.length);
    out.signed(size);
    // Each sample is stored as its difference from the Paeth estimate of its neighbours.
    changes.forEach((change, index) => out.signed(change - predictPaeth(changes, index, size)));
    out.signed(decks.length);
    for (const { road, from, to } of decks) {
      out.signed(road);
      out.signed(Math.round(from * 100));
      out.signed(Math.round((to - from) * 100));
    }
    return Uint8Array.from(out.bytes);
  });
  const header = 8 + used.length * 8;
  const bytes = new Uint8Array(header + bodies.reduce((sum, { length }) => sum + length, 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC_PAETH, true);
  view.setUint32(4, used.length, true);
  let at = header;
  used.forEach(({ id }, index) => {
    const [x, z] = id.split(",").map(Number) as [number, number];
    view.setInt16(8 + index * 8, x, true);
    view.setInt16(10 + index * 8, z, true);
    view.setUint32(12 + index * 8, at, true);
    bytes.set(bodies[index]!, at);
    at += bodies[index]!.length;
  });
  return bytes;
}

function predict(values: Int16Array, index: number, size: number): number {
  const column = index % size;
  const west = column ? values[index - 1]! : 0;
  if (index < size) return west;
  const north = values[index - size]!;
  return column ? west + north - values[index - size - 1]! : north;
}

function predictPaeth(values: Int16Array, index: number, size: number): number {
  const column = index % size;
  const west = column ? values[index - 1]! : 0;
  if (index < size) return west;
  const north = values[index - size]!;
  if (!column) return north;
  const northwest = values[index - size - 1]!;
  const estimate = west + north - northwest;
  const westGap = Math.abs(estimate - west);
  const northGap = Math.abs(estimate - north);
  const cornerGap = Math.abs(estimate - northwest);
  return westGap <= northGap && westGap <= cornerGap
    ? west
    : northGap <= cornerGap
      ? north
      : northwest;
}

/** Accepts the file as stored (gzip) or already unpacked by the server. */
export async function parseRoadworks(source: Uint8Array): Promise<Roadworks> {
  let bytes = source;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([source as Uint8Array<ArrayBuffer>])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = bytes.length >= 8 ? view.getUint32(0, true) : 0;
  if (magic !== MAGIC && magic !== MAGIC_PAETH) throw new Error("Not a LISBOA roadworks file");
  const predictor = magic === MAGIC_PAETH ? predictPaeth : predict;
  const offsets = new Map<ChunkId, number>();
  for (let index = 0; index < view.getUint32(4, true); index += 1)
    offsets.set(
      `${view.getInt16(8 + index * 8, true)},${view.getInt16(10 + index * 8, true)}`,
      view.getUint32(12 + index * 8, true),
    );
  return {
    tile(id) {
      const at = offsets.get(id);
      if (at === undefined) return undefined;
      const read = new Reader(bytes, at);
      const size = read.signed();
      const changes = new Int16Array(size * size);
      for (let index = 0; index < changes.length; index += 1)
        changes[index] = predictor(changes, index, size) + read.signed();
      const decks = Array.from({ length: read.signed() }, () => {
        const road = read.signed();
        const from = read.signed() / 100;
        return { road, from, to: from + read.signed() / 100 };
      });
      return { changes, decks };
    },
  };
}

/** True when the chunk's ground, ramps and decks share one graded profile. */
export function isGraded(chunk: WorldChunk): boolean {
  return graded.has(chunk);
}

/** Carries the mark to a chunk copied from a graded one. */
export function keepGraded(from: WorldChunk, to: WorldChunk): WorldChunk {
  if (graded.has(from)) graded.add(to);
  return to;
}

export function applyRoadworks(chunk: WorldChunk, roadworks: Roadworks): WorldChunk {
  const works = roadworks.tile(chunk.id);
  const grid = chunk.terrain.heightmap;
  if (!works) return chunk;
  const size = Math.sqrt(works.changes.length);
  const skip = (size - 1) / (grid.columns - 1);
  // Distant tiles use every second sample. Anything else is a different grid.
  if (!Number.isInteger(skip) || grid.columns !== grid.rows) return chunk;
  const samples = grid.samples.map((height, index) => {
    if (height === null) return null;
    const row = Math.floor(index / grid.columns);
    const change = works.changes[row * skip * size + (index - row * grid.columns) * skip]!;
    return height + change / 100;
  });
  const heightmap = { ...grid, samples };
  const surface = preparedHeightGrid(heightmap);
  const decks = new Map(works.decks.map((deck) => [deck.road, deck]));
  // Streets on the ground meet a ramp at the ramp's height, not at the ground's.
  const ends = new Map<string, number>();
  for (const { road, from, to } of works.decks) {
    const edge = chunk.roads[road];
    if (!edge) continue;
    ends.set(edge.from, from);
    ends.set(edge.to, to);
  }
  const roads = chunk.roads.map((edge, index): RoadEdge => {
    if (edge.tunnel) return edge;
    const deck = decks.get(index);
    const last = edge.points.length - 1;
    const height = ({ x, y, z }: Vec3, at: number) => {
      if (deck) return deck.from + ((deck.to - deck.from) * at) / last;
      const end = at === 0 ? ends.get(edge.from) : at === last ? ends.get(edge.to) : undefined;
      return end ?? sampleHeight(surface, x, z) ?? y;
    };
    const points = edge.points.map((point, at) => ({
      x: point.x,
      y: height(point, at),
      z: point.z,
    }));
    const updated = { ...edge, points };
    // Where the ground is too coarse to carry a street, render and collide with its deck
    // without renaming it to a bridge ramp (which hides it from traffic and GPS routing).
    if (deck && !edge.bridge && !edge.id.startsWith("ramp:")) gradedDecks.add(updated);
    return updated;
  });
  const next = { ...chunk, terrain: { ...chunk.terrain, heightmap }, roads };
  graded.add(next);
  return next;
}
