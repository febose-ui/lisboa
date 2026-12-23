import type { ChunkId, RoadClass, RoadEdge, TravelDirection, Vec2, Vec3 } from "../contracts";
import type { WholeBuilding } from "../world/buildings";
import type { SplatSurroundings } from "../world/terrain";
import { markRoadworksDeck } from "../world/terrain/roadworks";

const CUT_BUILDINGS_MAGIC = [0x4c, 0x43, 0x42, 0x31];
const CUT_STREETS_MAGIC = [0x4c, 0x43, 0x53, 0x31];
const TILE_MARGINS_MAGIC = [0x4c, 0x54, 0x4d, 0x31];
const VERSION = 1;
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

export type CutStreetEntry = readonly [
  id: string,
  from: string,
  to: string,
  kind: RoadClass,
  lanes: number,
  oneway: TravelDirection,
  speedKph: number,
  layer: number,
  form: 0 | 1 | 2,
  points: readonly number[],
];

export interface CutStreetsData {
  readonly version: number;
  readonly edges: readonly CutStreetEntry[];
  readonly tiles: Readonly<Record<ChunkId, readonly number[]>>;
}

export type CutBuildingsEntry = readonly [
  ground: readonly [low: number, high: number, storeys?: number],
  outer: readonly number[],
  ...holes: (readonly number[])[],
];

export interface CutBuildingsData {
  readonly version: number;
  readonly buildings: Readonly<Record<string, CutBuildingsEntry>>;
}

export type TileMarginsEntry = readonly [
  buildings: readonly (readonly number[])[],
  roads: readonly (readonly [RoadClass, ...number[]])[],
];

export interface TileMarginsData {
  readonly version: number;
  readonly tiles: Readonly<Record<ChunkId, TileMarginsEntry>>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function writeString(view: DataView, bytes: Uint8Array, at: number, value: string): number {
  const text = encoder.encode(value);
  view.setUint16(at, text.length, true);
  bytes.set(text, at + 2);
  return at + 2 + text.length;
}

function readString(bytes: Uint8Array, view: DataView, at: number): [string, number] {
  const length = view.getUint16(at, true);
  return [decoder.decode(bytes.subarray(at + 2, at + 2 + length)), at + 2 + length];
}

function buildIndex(
  bytes: Uint8Array,
  view: DataView,
  count: number,
  start: number,
): { index: Map<string, number>; end: number } {
  const index = new Map<string, number>();
  let at = start;
  for (let entry = 0; entry < count; entry += 1) {
    const [id, next] = readString(bytes, view, at);
    at = next;
    index.set(id, view.getUint32(at, true));
    at += 4;
  }
  return { index, end: at };
}

export function encodeCutBuildings(data: CutBuildingsData): Uint8Array {
  const entries = Object.entries(data.buildings);
  const bodies: Uint8Array[] = [];
  const indexSize = entries.reduce((sum, [id]) => sum + 2 + encoder.encode(id).length + 4, 0);
  const header = 12 + indexSize;
  let offset = header;
  const offsets: number[] = [];
  for (const [, entry] of entries) {
    const [ground, outer, ...holes] = entry;
    const rings = [outer, ...holes];
    let size = 2 + 2 + 2 + 2;
    for (const ring of rings) size += 2 + (ring.length / 2) * 8;
    const body = new Uint8Array(size);
    const view = new DataView(body.buffer);
    view.setInt16(0, Math.round(ground[0] * 100), true);
    view.setInt16(2, Math.round(ground[1] * 100), true);
    view.setInt16(4, ground[2] === undefined ? -1 : ground[2], true);
    view.setUint16(6, holes.length, true);
    let at = 8;
    for (const ring of rings) {
      view.setUint16(at, ring.length / 2, true);
      at += 2;
      for (let point = 0; point < ring.length; point += 2) {
        view.setInt32(at, Math.round(ring[point]! * 1000), true);
        view.setInt32(at + 4, Math.round(ring[point + 1]! * 1000), true);
        at += 8;
      }
    }
    offsets.push(offset);
    bodies.push(body);
    offset += body.length;
  }
  const bytes = new Uint8Array(offset);
  bytes.set(CUT_BUILDINGS_MAGIC, 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, entries.length, true);
  let at = 12;
  entries.forEach(([id], index) => {
    at = writeString(view, bytes, at, id);
    view.setUint32(at, offsets[index]!, true);
    at += 4;
  });
  bodies.forEach((body, index) => bytes.set(body, offsets[index]!));
  return bytes;
}

export function decodeCutBuildings(
  bytes: Uint8Array,
): ((id: string) => WholeBuilding | undefined) | undefined {
  if (bytes.length < 12 || CUT_BUILDINGS_MAGIC.some((value, index) => bytes[index] !== value)) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== VERSION) return undefined;
  const count = view.getUint32(8, true);
  const { index } = buildIndex(bytes, view, count, 12);
  const ring = (at: number): [Vec2[], number] => {
    const points = view.getUint16(at, true);
    at += 2;
    const result = new Array<Vec2>(points);
    for (let point = 0; point < points; point += 1) {
      result[point] = {
        x: view.getInt32(at, true) / 1000,
        z: view.getInt32(at + 4, true) / 1000,
      };
      at += 8;
    }
    return [result, at];
  };
  return (id) => {
    const offset = index.get(id);
    if (offset === undefined) return undefined;
    let at = offset;
    const low = view.getInt16(at, true) / 100;
    const high = view.getInt16(at + 2, true) / 100;
    const storeys = view.getInt16(at + 4, true);
    const holeCount = view.getUint16(at + 6, true);
    at += 8;
    const [outer, next] = ring(at);
    at = next;
    const holes: Vec2[][] = [];
    for (let hole = 0; hole < holeCount; hole += 1) {
      const [points, after] = ring(at);
      holes.push(points);
      at = after;
    }
    return {
      ground: [low, high],
      ...(storeys >= 0 ? { storeys } : {}),
      footprint: { outer, holes },
    };
  };
}

function writeVarint(out: number[], value: number): void {
  let rest = value;
  while (rest > 127) {
    out.push((rest % 128) | 128);
    rest = Math.floor(rest / 128);
  }
  out.push(rest);
}

function readVarint(bytes: Uint8Array, at: number): [number, number] {
  let value = 0;
  let scale = 1;
  let byte: number;
  do {
    byte = bytes[at++] ?? 0;
    value += (byte & 127) * scale;
    scale *= 128;
  } while (byte > 127);
  return [value, at];
}

export function encodeCutStreets(data: CutStreetsData): Uint8Array {
  const edges = data.edges;
  const tiles = Object.entries(data.tiles) as [ChunkId, readonly number[]][];
  const indexWidth = edges.length <= 65535 ? 2 : 4;
  const edgeBodies = edges.map((entry) => {
    const [id, from, to, kind, lanes, oneway, speedKph, layer, form, flat] = entry;
    const points = flat.length / 3;
    const size =
      2 +
      encoder.encode(id).length +
      2 +
      encoder.encode(from).length +
      2 +
      encoder.encode(to).length +
      1 +
      1 +
      1 +
      2 +
      1 +
      1 +
      2 +
      points * 10;
    const body = new Uint8Array(size);
    const view = new DataView(body.buffer);
    let at = 0;
    at = writeString(view, body, at, id);
    at = writeString(view, body, at, from);
    at = writeString(view, body, at, to);
    view.setUint8(at, Math.max(0, CLASSES.indexOf(kind)));
    at += 1;
    view.setUint8(at, lanes);
    at += 1;
    view.setUint8(at, Math.max(0, DIRECTIONS.indexOf(oneway)));
    at += 1;
    view.setUint16(at, speedKph, true);
    at += 2;
    view.setInt8(at, layer);
    at += 1;
    view.setUint8(at, form);
    at += 1;
    view.setUint16(at, points, true);
    at += 2;
    for (let point = 0; point < flat.length; point += 3) {
      view.setInt32(at, Math.round(flat[point]! * 100), true);
      view.setInt16(at + 4, Math.round(flat[point + 1]! * 100), true);
      view.setInt32(at + 6, Math.round(flat[point + 2]! * 100), true);
      at += 10;
    }
    return body;
  });
  const lengths: number[] = [];
  for (const body of edgeBodies) writeVarint(lengths, body.length);
  const tileIndexSize = tiles.reduce((sum, [id]) => sum + 2 + encoder.encode(id).length + 2 + 4, 0);
  const tileListsSize = tiles.reduce((sum, [, list]) => sum + list.length * indexWidth, 0);
  const edgeDataStart = 24 + lengths.length + tileIndexSize + tileListsSize;
  let offset = edgeDataStart;
  const edgeOffsets = new Array<number>(edges.length);
  for (let index = 0; index < edges.length; index += 1) {
    edgeOffsets[index] = offset;
    offset += edgeBodies[index]!.length;
  }
  const bytes = new Uint8Array(offset);
  bytes.set(CUT_STREETS_MAGIC, 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, edges.length, true);
  view.setUint32(12, tiles.length, true);
  view.setUint32(16, edgeDataStart, true);
  view.setUint32(20, indexWidth, true);
  bytes.set(lengths, 24);
  let at = 24 + lengths.length;
  let listAt = at + tileIndexSize;
  for (const [id, list] of tiles) {
    at = writeString(view, bytes, at, id);
    view.setUint16(at, list.length, true);
    at += 2;
    view.setUint32(at, listAt, true);
    at += 4;
    for (const index of list) {
      if (indexWidth === 2) {
        view.setUint16(listAt, index, true);
        listAt += 2;
      } else {
        view.setUint32(listAt, index, true);
        listAt += 4;
      }
    }
  }
  for (let index = 0; index < edges.length; index += 1)
    bytes.set(edgeBodies[index]!, edgeOffsets[index]!);
  return bytes;
}

export function decodeCutStreets(
  bytes: Uint8Array,
): ((id: ChunkId) => readonly RoadEdge[]) | undefined {
  if (bytes.length < 24 || CUT_STREETS_MAGIC.some((value, index) => bytes[index] !== value)) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== VERSION) return undefined;
  const edgeCount = view.getUint32(8, true);
  const tileCount = view.getUint32(12, true);
  const edgeDataStart = view.getUint32(16, true);
  const indexWidth = view.getUint32(20, true);
  const edgeOffsets = new Uint32Array(edgeCount);
  let at = 24;
  let offset = edgeDataStart;
  for (let index = 0; index < edgeCount; index += 1) {
    const [length, next] = readVarint(bytes, at);
    at = next;
    edgeOffsets[index] = offset;
    offset += length;
  }
  const tiles = new Map<string, { count: number; offset: number }>();
  for (let index = 0; index < tileCount; index += 1) {
    const [id, next] = readString(bytes, view, at);
    at = next;
    const count = view.getUint16(at, true);
    at += 2;
    const listOffset = view.getUint32(at, true);
    at += 4;
    tiles.set(id, { count, offset: listOffset });
  }
  const cache = new Map<number, RoadEdge>();
  const readEdge = (index: number): RoadEdge => {
    const cached = cache.get(index);
    if (cached) return cached;
    let edgeAt = edgeOffsets[index]!;
    const [id, afterId] = readString(bytes, view, edgeAt);
    edgeAt = afterId;
    const [from, afterFrom] = readString(bytes, view, edgeAt);
    edgeAt = afterFrom;
    const [to, afterTo] = readString(bytes, view, edgeAt);
    edgeAt = afterTo;
    const kind = CLASSES[view.getUint8(edgeAt)] ?? "residential";
    edgeAt += 1;
    const lanes = view.getUint8(edgeAt);
    edgeAt += 1;
    const oneway = DIRECTIONS[view.getUint8(edgeAt)] ?? "both";
    edgeAt += 1;
    const speedKph = view.getUint16(edgeAt, true);
    edgeAt += 2;
    const layer = view.getInt8(edgeAt);
    edgeAt += 1;
    const form = view.getUint8(edgeAt);
    edgeAt += 1;
    const pointCount = view.getUint16(edgeAt, true);
    edgeAt += 2;
    const points = new Array<Vec3>(pointCount);
    for (let point = 0; point < pointCount; point += 1) {
      points[point] = {
        x: view.getInt32(edgeAt, true) / 100,
        y: view.getInt16(edgeAt + 4, true) / 100,
        z: view.getInt32(edgeAt + 6, true) / 100,
      };
      edgeAt += 10;
    }
    const edge: RoadEdge = {
      id,
      from,
      to,
      points,
      class: kind,
      lanes,
      oneway,
      speedKph,
      layer,
      bridge: form === 1,
      tunnel: false,
    };
    const result = form === 2 ? markRoadworksDeck(edge) : edge;
    cache.set(index, result);
    return result;
  };
  return (id) => {
    const tile = tiles.get(id);
    if (!tile) return [];
    const result = new Array<RoadEdge>(tile.count);
    for (let index = 0; index < tile.count; index += 1) {
      const edgeIndex =
        indexWidth === 2
          ? view.getUint16(tile.offset + index * 2, true)
          : view.getUint32(tile.offset + index * 4, true);
      result[index] = readEdge(edgeIndex);
    }
    return result;
  };
}

export function encodeTileMargins(data: TileMarginsData): Uint8Array {
  const entries = Object.entries(data.tiles) as [ChunkId, TileMarginsEntry][];
  const bodies: Uint8Array[] = [];
  const indexSize = entries.reduce((sum, [id]) => sum + 2 + encoder.encode(id).length + 4, 0);
  const header = 12 + indexSize;
  let offset = header;
  const offsets: number[] = [];
  for (const [, tile] of entries) {
    const [buildings, roads] = tile;
    let size = 2 + buildings.length * 8 + 2;
    for (const road of roads) size += 1 + 2 + ((road.length - 1) / 2) * 4;
    const body = new Uint8Array(size);
    const view = new DataView(body.buffer);
    view.setUint16(0, buildings.length, true);
    let at = 2;
    for (const building of buildings) {
      for (let value = 0; value < 4; value += 1) {
        view.setInt16(at, building[value] ?? 0, true);
        at += 2;
      }
    }
    view.setUint16(at, roads.length, true);
    at += 2;
    for (const road of roads) {
      const [kind, ...flat] = road;
      const kindIndex = CLASSES.indexOf(kind);
      view.setUint8(at, kindIndex < 0 ? 0 : kindIndex);
      at += 1;
      const points = flat.length / 2;
      view.setUint16(at, points, true);
      at += 2;
      for (let point = 0; point < points; point += 1) {
        view.setInt16(at, flat[point * 2] ?? 0, true);
        view.setInt16(at + 2, flat[point * 2 + 1] ?? 0, true);
        at += 4;
      }
    }
    offsets.push(offset);
    bodies.push(body);
    offset += body.length;
  }
  const bytes = new Uint8Array(offset);
  bytes.set(TILE_MARGINS_MAGIC, 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, entries.length, true);
  let at = 12;
  entries.forEach(([id], index) => {
    at = writeString(view, bytes, at, id);
    view.setUint32(at, offsets[index]!, true);
    at += 4;
  });
  bodies.forEach((body, index) => bytes.set(body, offsets[index]!));
  return bytes;
}

export function decodeTileMargins(
  bytes: Uint8Array,
): ((id: ChunkId) => SplatSurroundings | undefined) | undefined {
  if (bytes.length < 12 || TILE_MARGINS_MAGIC.some((value, index) => bytes[index] !== value)) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== VERSION) return undefined;
  const count = view.getUint32(8, true);
  const { index } = buildIndex(bytes, view, count, 12);
  return (id) => {
    const offset = index.get(id);
    if (offset === undefined) return undefined;
    const [column = 0, row = 0] = id.split(",").map(Number);
    const x = (value: number) => column * 250 + value / 10;
    const z = (value: number) => row * 250 + value / 10;
    let at = offset;
    const buildingCount = view.getUint16(at, true);
    at += 2;
    const buildings = new Array<{ minX: number; minZ: number; maxX: number; maxZ: number }>(
      buildingCount,
    );
    for (let building = 0; building < buildingCount; building += 1) {
      const minX = view.getInt16(at, true);
      const minZ = view.getInt16(at + 2, true);
      const maxX = view.getInt16(at + 4, true);
      const maxZ = view.getInt16(at + 6, true);
      at += 8;
      buildings[building] = { minX: x(minX), minZ: z(minZ), maxX: x(maxX), maxZ: z(maxZ) };
    }
    const roadCount = view.getUint16(at, true);
    at += 2;
    const roads = new Array<{ class: RoadClass; points: Vec2[] }>(roadCount);
    for (let road = 0; road < roadCount; road += 1) {
      const kind = CLASSES[view.getUint8(at)] ?? "residential";
      at += 1;
      const points = view.getUint16(at, true);
      at += 2;
      const line = new Array<Vec2>(points);
      for (let point = 0; point < points; point += 1) {
        line[point] = {
          x: x(view.getInt16(at, true)),
          z: z(view.getInt16(at + 2, true)),
        };
        at += 4;
      }
      roads[road] = { class: kind, points: line };
    }
    return { buildings, roads };
  };
}
