import type { ChunkId, RoadEdge, Vec3, WorldChunk } from "../../contracts";
import { CHUNK_SIZE } from "../../contracts";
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
  /** Finished street pieces of neighbouring tiles that shape a junction near the tile line. */
  readonly beyond?: readonly RoadEdge[];
  /** Streets of neighbouring tiles that colour this tile's ground. Only their plan is kept. */
  readonly beside?: readonly RoadEdge[];
}

export interface DeckHeights {
  readonly road: number;
  readonly from: number;
  readonly to: number;
  /** Heights between the ends where the profile curves, by share of the length. */
  readonly via?: readonly { readonly t: number; readonly y: number }[];
}

export interface Roadworks {
  tile(id: ChunkId): TileRoadworks | undefined;
}

const MAGIC = 0x3157524c;
const MAGIC_PAETH = 0x3257524c;
const MAGIC_RANGE = 0x3357524c;
const MAGIC_CURVED = 0x3457524c;
/** Closes a file that lists the streets cut by tile lines. Readers that predate it skip the list. */
const MAGIC_CUTS = 0x5354554c;
const graded = new WeakSet<WorldChunk>();
const gradedDecks = new WeakSet<RoadEdge>();
const cutStreets = new WeakMap<RoadEdge, readonly RoadEdge[]>();
const besideStreets = new WeakMap<WorldChunk["terrain"], readonly RoadEdge[]>();

/** True when `applyRoadworks` gave this ground road smooth deck heights above the terrain. */
export function isRoadworksDeck(edge: RoadEdge): boolean {
  return gradedDecks.has(edge);
}

/** Marks a road edge as carrying roadworks deck heights (for tests and derived chunks). */
export function markRoadworksDeck<T extends RoadEdge>(edge: T): T {
  gradedDecks.add(edge);
  return edge;
}

/**
 * Pieces just past the tile line that belong to junctions these roads take part in. Both
 * tiles know the whole junction, so each can stop its streets in the same place.
 */
export function roadsBeyond(roads: readonly RoadEdge[]): readonly RoadEdge[] {
  for (const edge of roads) {
    const pieces = cutStreets.get(edge);
    if (pieces) return pieces;
  }
  return [];
}

/** Attaches pieces for `roadsBeyond` (for tests and derived chunks). */
export function markRoadsBeyond(
  roads: readonly RoadEdge[],
  beyond: readonly RoadEdge[],
): readonly RoadEdge[] {
  for (const edge of roads) cutStreets.set(edge, beyond);
  return roads;
}

/** Streets just past the tile line, so the ground takes the same colour on both sides of it. */
export function streetsBeside(chunk: WorldChunk): readonly RoadEdge[] {
  return besideStreets.get(chunk.terrain) ?? [];
}

/** Attaches streets for `streetsBeside` (for tests and derived chunks). */
export function markStreetsBeside(chunk: WorldChunk, beside: readonly RoadEdge[]): WorldChunk {
  besideStreets.set(chunk.terrain, beside);
  return chunk;
}

type CutPiece = readonly [
  id: string,
  from: string,
  to: string,
  kind: RoadEdge["class"],
  lanes: number,
  oneway: RoadEdge["oneway"],
  layer: number,
  /** 1 for a bridge and 2 for a street that carries its own graded surface. */
  form: 0 | 1 | 2,
  coordinates: readonly number[],
];
type BesidePiece = readonly [
  id: string,
  kind: RoadEdge["class"],
  lanes: number,
  oneway: RoadEdge["oneway"],
  /** The first point from the tile's corner, then steps from point to point. */
  decimetres: readonly number[],
];
interface CutTable {
  readonly exactPlan?: boolean;
  readonly pieces: readonly CutPiece[];
  readonly tiles: Readonly<Record<string, readonly number[]>>;
  readonly beside?: Readonly<Record<string, readonly BesidePiece[]>>;
}

function encodeCuts(
  tiles: readonly (TileRoadworks & { readonly id: ChunkId })[],
): Uint8Array | undefined {
  const known = new Map<string, number>();
  const pieces: CutPiece[] = [];
  const lists: Record<string, number[]> = {};
  for (const { id: tile, beyond } of tiles) {
    if (!beyond?.length) continue;
    lists[tile] = beyond.map((edge) => {
      let at = known.get(edge.id);
      if (at === undefined) {
        known.set(edge.id, (at = pieces.length));
        const { id, from, to, class: kind, lanes, oneway, layer, points } = edge;
        const form = edge.bridge ? 1 : isRoadworksDeck(edge) ? 2 : 0;
        const flat = points.flatMap(({ x, y, z }) => [x, Math.round(y * 100), z]);
        pieces.push([id, from, to, kind, lanes, oneway, layer, form, flat]);
      }
      return at;
    });
  }
  const plans: Record<string, BesidePiece[]> = {};
  for (const { id: tile, beside } of tiles) {
    if (!beside?.length) continue;
    plans[tile] = beside.map((edge) => {
      let [x, z] = cornerOf(tile);
      const flat = edge.points.flatMap((point) => {
        const step = [Math.round(point.x * 10) - x, Math.round(point.z * 10) - z];
        x += step[0]!;
        z += step[1]!;
        return step;
      });
      return [edge.id, edge.class, edge.lanes, edge.oneway, flat];
    });
  }
  if (!pieces.length && !Object.keys(plans).length) return undefined;
  const table: CutTable = { pieces, tiles: lists, beside: plans, exactPlan: true };
  return new TextEncoder().encode(JSON.stringify(table));
}

function decodeCuts(
  bytes: Uint8Array,
  view: DataView,
): (id: ChunkId) => Pick<TileRoadworks, "beyond" | "beside"> {
  const end = bytes.length - 8;
  if (end < 0 || view.getUint32(end + 4, true) !== MAGIC_CUTS) return () => ({});
  const text = new TextDecoder().decode(bytes.subarray(view.getUint32(end, true), end));
  const table = JSON.parse(text) as CutTable;
  const scale = table.exactPlan ? 1 : 100;
  const known = new Map<number, RoadEdge>();
  const cut = (at: number) => {
    const seen = known.get(at);
    if (seen) return seen;
    const [id, from, to, kind, lanes, oneway, layer, form, flat] = table.pieces[at]!;
    const points: Vec3[] = [];
    for (let i = 0; i < flat.length; i += 3)
      points.push({ x: flat[i]! / scale, y: flat[i + 1]! / 100, z: flat[i + 2]! / scale });
    const edge: RoadEdge = {
      ...{ id, from, to, points, lanes, oneway, layer, class: kind },
      speedKph: 30,
      bridge: form === 1,
      tunnel: false,
    };
    if (form === 2) markRoadworksDeck(edge);
    known.set(at, edge);
    return edge;
  };
  return (tile) => {
    const beyond = table.tiles[tile]?.map(cut);
    const beside = table.beside?.[tile]?.map((piece) => planOf(tile, piece));
    return { ...(beyond ? { beyond } : {}), ...(beside ? { beside } : {}) };
  };
}

function cornerOf(tile: string): [number, number] {
  const [column = 0, row = 0] = tile.split(",").map(Number);
  return [column * CHUNK_SIZE * 10, row * CHUNK_SIZE * 10];
}

function planOf(tile: string, [id, kind, lanes, oneway, flat]: BesidePiece): RoadEdge {
  let [x, z] = cornerOf(tile);
  const points: Vec3[] = [];
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i]!;
    z += flat[i + 1]!;
    points.push({ x: x / 10, y: 0, z: z / 10 });
  }
  return {
    ...{ id, from: `${id}<`, to: `${id}>`, points, lanes, oneway, layer: 0, class: kind },
    speedKph: 30,
    bridge: false,
    tunnel: false,
  };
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
    public at: number,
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

const RANGE_TOP = 1 << 24;
const RANGE_BOTTOM = 1 << 16;
const PROB_TOTAL = 2048;
const PROB_SHIFT = 5;
const MODEL_SIZES = { zero: 64, sign: 16, unary: 32, bits: 512 } as const;
const MODEL_TOTAL = MODEL_SIZES.zero + MODEL_SIZES.sign + MODEL_SIZES.unary + MODEL_SIZES.bits;

class RangeEncoder {
  low = 0;
  range = 0xffffffff;
  readonly bytes: number[] = [];
  encode(cumulative: number, frequency: number, total: number): void {
    this.range = Math.floor(this.range / total);
    this.low = (this.low + cumulative * this.range) >>> 0;
    this.range *= frequency;
    while (
      (this.low ^ ((this.low + this.range) >>> 0)) >>> 0 < RANGE_TOP ||
      (this.range < RANGE_BOTTOM && ((this.range = -this.low & (RANGE_BOTTOM - 1)), true))
    ) {
      this.bytes.push((this.low >>> 24) & 0xff);
      this.low = (this.low << 8) >>> 0;
      this.range = (this.range << 8) >>> 0;
    }
  }
  finish(): Uint8Array {
    for (let index = 0; index < 4; index += 1) {
      this.bytes.push((this.low >>> 24) & 0xff);
      this.low = (this.low << 8) >>> 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

class RangeDecoder {
  low = 0;
  range = 0xffffffff;
  code = 0;
  constructor(
    private readonly bytes: Uint8Array,
    public at: number,
  ) {
    for (let index = 0; index < 4; index += 1)
      this.code = ((this.code << 8) | (this.bytes[this.at++] ?? 0)) >>> 0;
  }
  peek(total: number): number {
    this.range = Math.floor(this.range / total);
    const value = Math.floor((this.code - this.low) / this.range);
    return Math.max(0, Math.min(total - 1, value));
  }
  decode(cumulative: number, frequency: number): void {
    this.low = (this.low + cumulative * this.range) >>> 0;
    this.range *= frequency;
    while (
      (this.low ^ ((this.low + this.range) >>> 0)) >>> 0 < RANGE_TOP ||
      (this.range < RANGE_BOTTOM && ((this.range = -this.low & (RANGE_BOTTOM - 1)), true))
    ) {
      this.code = ((this.code << 8) | (this.bytes[this.at++] ?? 0)) >>> 0;
      this.low = (this.low << 8) >>> 0;
      this.range = (this.range << 8) >>> 0;
    }
  }
}

class BitModels {
  readonly zero: Uint16Array;
  readonly sign: Uint16Array;
  readonly unary: Uint16Array;
  readonly bits: Uint16Array;
  constructor(initial: Uint16Array) {
    this.zero = initial.slice(0, MODEL_SIZES.zero);
    this.sign = initial.slice(MODEL_SIZES.zero, MODEL_SIZES.zero + MODEL_SIZES.sign);
    this.unary = initial.slice(
      MODEL_SIZES.zero + MODEL_SIZES.sign,
      MODEL_SIZES.zero + MODEL_SIZES.sign + MODEL_SIZES.unary,
    );
    this.bits = initial.slice(MODEL_SIZES.zero + MODEL_SIZES.sign + MODEL_SIZES.unary);
  }
  encode(encoder: RangeEncoder, model: Uint16Array, index: number, bit: number): void {
    const probability = model[index]!;
    if (bit === 0) {
      encoder.encode(0, probability, PROB_TOTAL);
      model[index] = probability + ((PROB_TOTAL - probability) >> PROB_SHIFT);
    } else {
      encoder.encode(probability, PROB_TOTAL - probability, PROB_TOTAL);
      model[index] = probability - (probability >> PROB_SHIFT);
    }
  }
  decode(decoder: RangeDecoder, model: Uint16Array, index: number): number {
    const probability = model[index]!;
    const value = decoder.peek(PROB_TOTAL);
    if (value < probability) {
      decoder.decode(0, probability);
      model[index] = probability + ((PROB_TOTAL - probability) >> PROB_SHIFT);
      return 0;
    }
    decoder.decode(probability, PROB_TOTAL - probability);
    model[index] = probability - (probability >> PROB_SHIFT);
    return 1;
  }
}

function predictMed(values: Int16Array, index: number, size: number): number {
  const column = index % size;
  const west = column ? values[index - 1]! : 0;
  if (index < size) return west;
  const north = values[index - size]!;
  if (!column) return north;
  const northwest = values[index - size - 1]!;
  if (northwest >= Math.max(west, north)) return Math.min(west, north);
  if (northwest <= Math.min(west, north)) return Math.max(west, north);
  return west + north - northwest;
}

function residualContext(values: Int16Array, index: number, size: number): number {
  const column = index % size;
  const west = column ? values[index - 1]! : 0;
  const north = index >= size ? values[index - size]! : 0;
  const northwest = column && index >= size ? values[index - size - 1]! : 0;
  const previous = index ? values[index - 1]! : 0;
  return (
    (west === 0 ? 1 : 0) |
    (north === 0 ? 2 : 0) |
    (northwest === 0 ? 4 : 0) |
    (previous === 0 ? 8 : 0) |
    (Math.abs(west) > 3 ? 16 : 0) |
    (Math.abs(north) > 3 ? 32 : 0)
  );
}

function trainModels(tiles: readonly TileRoadworks[]): Uint16Array {
  const counts = new Uint32Array(MODEL_TOTAL * 2);
  const offset = {
    zero: 0,
    sign: MODEL_SIZES.zero,
    unary: MODEL_SIZES.zero + MODEL_SIZES.sign,
    bits: MODEL_SIZES.zero + MODEL_SIZES.sign + MODEL_SIZES.unary,
  };
  for (const { changes } of tiles) {
    const size = Math.sqrt(changes.length);
    for (let index = 0; index < changes.length; index += 1) {
      const residual = changes[index]! - predictMed(changes, index, size);
      const context = residualContext(changes, index, size);
      counts[(offset.zero + context) * 2 + (residual === 0 ? 0 : 1)]! += 1;
      if (residual === 0) continue;
      counts[(offset.sign + (context & 15)) * 2 + (residual < 0 ? 1 : 0)]! += 1;
      const magnitude = Math.abs(residual);
      let bits = 0;
      while (1 << (bits + 1) <= magnitude) bits += 1;
      for (let bit = 0; bit < bits; bit += 1) counts[(offset.unary + bit) * 2 + 1]! += 1;
      counts[(offset.unary + bits) * 2]! += 1;
      for (let bit = bits - 1; bit >= 0; bit -= 1)
        counts[(offset.bits + bits * 16 + bit) * 2 + ((magnitude >> bit) & 1)]! += 1;
    }
  }
  const initial = new Uint16Array(MODEL_TOTAL);
  for (let index = 0; index < MODEL_TOTAL; index += 1) {
    const zeros = counts[index * 2]!;
    const ones = counts[index * 2 + 1]!;
    initial[index] = Math.max(
      1,
      Math.min(2047, Math.round((PROB_TOTAL * (zeros + 0.5)) / (zeros + ones + 1))),
    );
  }
  return initial;
}

function encodeChanges(changes: Int16Array, size: number, initial: Uint16Array): Uint8Array {
  const encoder = new RangeEncoder();
  const models = new BitModels(initial);
  for (let index = 0; index < changes.length; index += 1) {
    const residual = changes[index]! - predictMed(changes, index, size);
    const context = residualContext(changes, index, size);
    if (residual === 0) {
      models.encode(encoder, models.zero, context, 0);
      continue;
    }
    models.encode(encoder, models.zero, context, 1);
    models.encode(encoder, models.sign, context & 15, residual < 0 ? 1 : 0);
    const magnitude = Math.abs(residual);
    let bits = 0;
    while (1 << (bits + 1) <= magnitude) bits += 1;
    for (let bit = 0; bit < bits; bit += 1) models.encode(encoder, models.unary, bit, 1);
    models.encode(encoder, models.unary, bits, 0);
    for (let bit = bits - 1; bit >= 0; bit -= 1)
      models.encode(encoder, models.bits, bits * 16 + bit, (magnitude >> bit) & 1);
  }
  return encoder.finish();
}

function decodeChanges(decoder: RangeDecoder, size: number, initial: Uint16Array): Int16Array {
  const models = new BitModels(initial);
  const changes = new Int16Array(size * size);
  for (let index = 0; index < changes.length; index += 1) {
    const context = residualContext(changes, index, size);
    if (models.decode(decoder, models.zero, context) === 0) {
      changes[index] = predictMed(changes, index, size);
      continue;
    }
    const negative = models.decode(decoder, models.sign, context & 15);
    let bits = 0;
    while (models.decode(decoder, models.unary, bits) === 1) bits += 1;
    let magnitude = 1 << bits;
    for (let bit = bits - 1; bit >= 0; bit -= 1)
      magnitude |= models.decode(decoder, models.bits, bits * 16 + bit) << bit;
    changes[index] = predictMed(changes, index, size) + (negative ? -magnitude : magnitude);
  }
  return changes;
}

export function encodeRoadworks(
  tiles: readonly (TileRoadworks & { readonly id: ChunkId })[],
): Uint8Array {
  const used = tiles.filter(
    ({ changes, decks, beyond, beside }) =>
      decks.length || beyond?.length || beside?.length || changes.some(Boolean),
  );
  const initial = trainModels(used);
  const bodies = used.map(({ changes, decks }) => {
    const out = new Writer();
    const size = Math.sqrt(changes.length);
    out.signed(size);
    out.signed(decks.length);
    for (const { road, from, to, via = [] } of decks) {
      out.signed(road);
      out.signed(Math.round(from * 100));
      out.signed(Math.round((to - from) * 100));
      out.signed(via.length);
      for (const { t, y } of via) {
        out.signed(Math.round(t * 1000));
        out.signed(Math.round((y - from) * 100));
      }
    }
    const encoded = encodeChanges(changes, size, initial);
    return Uint8Array.from([...out.bytes, ...encoded]);
  });
  const header = 8 + used.length * 8 + MODEL_TOTAL * 2;
  const length = header + bodies.reduce((sum, { length }) => sum + length, 0) + 4;
  const cuts = encodeCuts(used);
  const bytes = new Uint8Array(length + (cuts ? cuts.length + 8 : 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC_CURVED, true);
  view.setUint32(4, used.length, true);
  let at = 8 + used.length * 8;
  for (const probability of initial) {
    view.setUint16(at, probability, true);
    at += 2;
  }
  used.forEach(({ id }, index) => {
    const [x, z] = id.split(",").map(Number) as [number, number];
    view.setInt16(8 + index * 8, x, true);
    view.setInt16(10 + index * 8, z, true);
    view.setUint32(12 + index * 8, at, true);
    bytes.set(bodies[index]!, at);
    at += bodies[index]!.length;
  });
  if (cuts) {
    bytes.set(cuts, length);
    view.setUint32(bytes.length - 8, length, true);
    view.setUint32(bytes.length - 4, MAGIC_CUTS, true);
  }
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
  if (![MAGIC, MAGIC_PAETH, MAGIC_RANGE, MAGIC_CURVED].includes(magic))
    throw new Error("Not a LISBOA roadworks file");
  const count = view.getUint32(4, true);
  const offsets = new Map<ChunkId, number>();
  for (let index = 0; index < count; index += 1)
    offsets.set(
      `${view.getInt16(8 + index * 8, true)},${view.getInt16(10 + index * 8, true)}`,
      view.getUint32(12 + index * 8, true),
    );
  const cache = new Map<ChunkId, TileRoadworks>();
  const CACHE_TILES = 48;
  const remember = (id: ChunkId, value: TileRoadworks) => {
    cache.delete(id);
    cache.set(id, value);
    if (cache.size > CACHE_TILES) cache.delete(cache.keys().next().value!);
    return value;
  };
  if (magic === MAGIC_RANGE || magic === MAGIC_CURVED) {
    const cutsOf = decodeCuts(bytes, view);
    const initial = new Uint16Array(MODEL_TOTAL);
    let at = 8 + count * 8;
    for (let index = 0; index < MODEL_TOTAL; index += 1) {
      initial[index] = view.getUint16(at, true);
      at += 2;
    }
    return {
      tile(id) {
        const hit = cache.get(id);
        if (hit) return remember(id, hit);
        const at = offsets.get(id);
        if (at === undefined) return undefined;
        const read = new Reader(bytes, at);
        const size = read.signed();
        const decks = Array.from({ length: read.signed() }, () => {
          const road = read.signed();
          const from = read.signed() / 100;
          const to = from + read.signed() / 100;
          const via = Array.from({ length: magic === MAGIC_CURVED ? read.signed() : 0 }, () => {
            const t = read.signed() / 1000;
            return { t, y: from + read.signed() / 100 };
          });
          return { road, from, to, ...(via.length ? { via } : {}) };
        });
        const changes = decodeChanges(new RangeDecoder(bytes, read.at), size, initial);
        return remember(id, { changes, decks, ...cutsOf(id) });
      },
    };
  }
  const predictor = magic === MAGIC_PAETH ? predictPaeth : predict;
  return {
    tile(id) {
      const hit = cache.get(id);
      if (hit) return remember(id, hit);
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
      return remember(id, { changes, decks });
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
    if (deck?.via && points.length === 2) {
      const [a, b] = points as [Vec3, Vec3];
      const between = deck.via.map(({ t, y }) => ({
        x: a.x + (b.x - a.x) * t,
        y,
        z: a.z + (b.z - a.z) * t,
      }));
      points.splice(1, 0, ...between);
    }
    const updated = { ...edge, points };
    // Where the ground is too coarse to carry a street, render and collide with its deck
    // without renaming it to a bridge ramp (which hides it from traffic and GPS routing).
    if (deck && !edge.bridge && !edge.id.startsWith("ramp:")) gradedDecks.add(updated);
    return updated;
  });
  const next = { ...chunk, terrain: { ...chunk.terrain, heightmap }, roads };
  graded.add(next);
  if (works.beyond) markRoadsBeyond(roads, works.beyond);
  if (works.beside) markStreetsBeside(next, works.beside);
  return next;
}
