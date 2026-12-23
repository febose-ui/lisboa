import type {
  AssetRef,
  BoundsXZ,
  ChunkId,
  GeoArea,
  GeoPoint,
  HeightGrid,
  NavData,
  RoadClass,
  RoadEdge,
  TravelDirection,
  Vec2,
  Vec3,
  WorldChunk,
  WorldLod,
} from "../../contracts";

export const TILE_MAGIC = "LSB1";
export const TILE_BINARY_VERSION = 1;

const ROAD_CLASSES: readonly RoadClass[] = [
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
const TRAVEL_DIRECTIONS: readonly TravelDirection[] = ["both", "forward", "reverse"];
const ASSET_FORMATS: readonly AssetRef["format"][] = ["glb", "gltf", "binary"];

export class TileDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TileDecodeError";
  }
}

class ByteWriter {
  private buffer: ArrayBuffer;
  private view: DataView;
  private offset = 0;
  private readonly encoder = new TextEncoder();

  constructor(capacity = 4096) {
    this.buffer = new ArrayBuffer(capacity);
    this.view = new DataView(this.buffer);
  }

  private reserve(bytes: number) {
    if (this.offset + bytes <= this.buffer.byteLength) return;
    let capacity = this.buffer.byteLength * 2;
    while (capacity < this.offset + bytes) capacity *= 2;
    const next = new ArrayBuffer(capacity);
    new Uint8Array(next).set(new Uint8Array(this.buffer, 0, this.offset));
    this.buffer = next;
    this.view = new DataView(next);
  }

  u8(value: number) {
    this.reserve(1);
    this.view.setUint8(this.offset, value);
    this.offset += 1;
  }

  u16(value: number) {
    this.reserve(2);
    this.view.setUint16(this.offset, value, true);
    this.offset += 2;
  }

  u32(value: number) {
    this.reserve(4);
    this.view.setUint32(this.offset, value, true);
    this.offset += 4;
  }

  i32(value: number) {
    this.reserve(4);
    this.view.setInt32(this.offset, value, true);
    this.offset += 4;
  }

  f32(value: number) {
    this.reserve(4);
    this.view.setFloat32(this.offset, value, true);
    this.offset += 4;
  }

  f64(value: number) {
    this.reserve(8);
    this.view.setFloat64(this.offset, value, true);
    this.offset += 8;
  }

  string(value: string) {
    const bytes = this.encoder.encode(value);
    this.u32(bytes.byteLength);
    this.reserve(bytes.byteLength);
    new Uint8Array(this.buffer, this.offset, bytes.byteLength).set(bytes);
    this.offset += bytes.byteLength;
  }

  vec2(value: Vec2) {
    this.f32(value.x);
    this.f32(value.z);
  }

  vec3(value: Vec3) {
    this.f32(value.x);
    this.f32(value.y);
    this.f32(value.z);
  }

  tags(tags: Readonly<Record<string, string>>) {
    const entries = Object.entries(tags).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    this.u32(entries.length);
    for (const [key, value] of entries) {
      this.string(key);
      this.string(value);
    }
  }

  finish(): Uint8Array {
    return new Uint8Array(this.buffer.slice(0, this.offset));
  }
}

class ByteReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private readonly decoder = new TextDecoder();
  offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset;
  }

  private need(bytes: number) {
    if (this.offset + bytes > this.bytes.byteLength) {
      throw new TileDecodeError("Tile payload ended unexpectedly");
    }
  }

  u8(): number {
    this.need(1);
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  i32(): number {
    this.need(4);
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f32(): number {
    this.need(4);
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f64(): number {
    this.need(8);
    const value = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return value;
  }

  string(): string {
    const length = this.u32();
    this.need(length);
    const value = this.decoder.decode(this.bytes.subarray(this.offset, this.offset + length));
    this.offset += length;
    return value;
  }

  vec2(): Vec2 {
    return { x: this.f32(), z: this.f32() };
  }

  vec3(): Vec3 {
    return { x: this.f32(), y: this.f32(), z: this.f32() };
  }

  tags(): Record<string, string> {
    const count = this.u32();
    if (count > 4096) throw new TileDecodeError(`Unreasonable tag count: ${count}`);
    const tags: Record<string, string> = {};
    for (let index = 0; index < count; index += 1) tags[this.string()] = this.string();
    return tags;
  }

  count(label: string, limit = 5_000_000): number {
    const value = this.u32();
    if (value > limit) throw new TileDecodeError(`Unreasonable ${label} count: ${value}`);
    return value;
  }
}

function fnv1a(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function writeArea(writer: ByteWriter, area: GeoArea) {
  writer.string(area.id);
  writer.tags(area.tags);
  writer.u32(area.footprint.outer.length);
  for (const point of area.footprint.outer) writer.vec2(point);
  writer.u32(area.footprint.holes.length);
  for (const hole of area.footprint.holes) {
    writer.u32(hole.length);
    for (const point of hole) writer.vec2(point);
  }
}

function readArea(reader: ByteReader): GeoArea {
  const id = reader.string();
  const tags = reader.tags();
  const outerCount = reader.count("outer ring", 1_000_000);
  const outer = new Array<Vec2>(outerCount);
  for (let index = 0; index < outerCount; index += 1) outer[index] = reader.vec2();
  const holeCount = reader.count("hole");
  const holes = new Array<Vec2[]>(holeCount);
  for (let hole = 0; hole < holeCount; hole += 1) {
    const count = reader.count("hole point", 1_000_000);
    const ring = new Array<Vec2>(count);
    for (let index = 0; index < count; index += 1) ring[index] = reader.vec2();
    holes[hole] = ring;
  }
  return { id, tags, footprint: { outer, holes } };
}

function writeAreaList(writer: ByteWriter, areas: readonly GeoArea[]) {
  writer.u32(areas.length);
  for (const area of areas) writeArea(writer, area);
}

function readAreaList(reader: ByteReader): GeoArea[] {
  const count = reader.count("area");
  const areas = new Array<GeoArea>(count);
  for (let index = 0; index < count; index += 1) areas[index] = readArea(reader);
  return areas;
}

function writeHeightGrid(writer: ByteWriter, grid: HeightGrid) {
  writer.u32(grid.columns);
  writer.u32(grid.rows);
  for (const sample of grid.samples) {
    // NaN is the compact sentinel for a missing DEM sample.
    writer.f32(sample === null ? Number.NaN : sample);
  }
}

function readHeightGrid(reader: ByteReader, bounds: BoundsXZ): HeightGrid {
  const columns = reader.count("height column", 4096);
  const rows = reader.count("height row", 4096);
  if (columns < 2 || rows < 2) throw new TileDecodeError("Height grid too small");
  const samples = new Array<number | null>(columns * rows);
  for (let index = 0; index < samples.length; index += 1) {
    const value = reader.f32();
    samples[index] = Number.isNaN(value) ? null : value;
  }
  return { bounds, columns, rows, samples };
}

function writeRoad(writer: ByteWriter, road: RoadEdge) {
  writer.string(road.id);
  writer.string(road.from);
  writer.string(road.to);
  writer.u32(road.points.length);
  for (const point of road.points) writer.vec3(point);
  const classIndex = ROAD_CLASSES.indexOf(road.class);
  writer.u8(classIndex < 0 ? ROAD_CLASSES.length : classIndex);
  writer.u16(road.lanes);
  writer.u8(Math.max(0, TRAVEL_DIRECTIONS.indexOf(road.oneway)));
  writer.u16(road.speedKph);
  writer.i32(road.layer);
  writer.u8((road.bridge ? 1 : 0) | (road.tunnel ? 2 : 0));
  writer.string(road.name ?? "");
}

function readRoad(reader: ByteReader): RoadEdge {
  const id = reader.string();
  const from = reader.string();
  const to = reader.string();
  const pointCount = reader.count("road point");
  const points = new Array<Vec3>(pointCount);
  for (let index = 0; index < pointCount; index += 1) points[index] = reader.vec3();
  const classIndex = reader.u8();
  const lanes = reader.u16();
  const directionIndex = reader.u8();
  const speedKph = reader.u16();
  const layer = reader.i32();
  const flags = reader.u8();
  const name = reader.string();
  const road: RoadEdge = {
    id,
    from,
    to,
    points,
    class: ROAD_CLASSES[classIndex] ?? "unclassified",
    lanes,
    oneway: TRAVEL_DIRECTIONS[directionIndex] ?? "both",
    speedKph,
    layer,
    bridge: (flags & 1) !== 0,
    tunnel: (flags & 2) !== 0,
    ...(name ? { name } : {}),
  };
  return road;
}

function writeNav(writer: ByteWriter, nav: NavData) {
  writer.u32(nav.nodes.length);
  for (const node of nav.nodes) {
    writer.string(node.id);
    writer.vec3(node.position);
  }
  writer.u32(nav.links.length);
  for (const link of nav.links) {
    writer.string(link.from);
    writer.string(link.to);
  }
}

function readNav(reader: ByteReader): NavData {
  const nodeCount = reader.count("nav node");
  const nodes = new Array<{ id: string; position: Vec3 }>(nodeCount);
  for (let index = 0; index < nodeCount; index += 1) {
    nodes[index] = { id: reader.string(), position: reader.vec3() };
  }
  const linkCount = reader.count("nav link");
  const links = new Array<{ from: string; to: string }>(linkCount);
  for (let index = 0; index < linkCount; index += 1) {
    links[index] = { from: reader.string(), to: reader.string() };
  }
  return { nodes, links };
}

/** Encodes one LOD of a chunk as a self-describing little-endian binary tile. */
export function encodeWorldChunk(chunk: WorldChunk): Uint8Array {
  const payload = new ByteWriter(16 * 1024);
  payload.string(chunk.id);
  const [column, row] = chunk.id.split(",").map(Number) as [number, number];
  payload.i32(column);
  payload.i32(row);
  payload.u8(chunk.lod);
  payload.f64(chunk.bounds.minX);
  payload.f64(chunk.bounds.minZ);
  payload.f64(chunk.bounds.maxX);
  payload.f64(chunk.bounds.maxZ);

  payload.u8(chunk.terrain.mesh ? 1 : 0);
  if (chunk.terrain.mesh) {
    payload.string(chunk.terrain.mesh.url);
    payload.u8(Math.max(0, ASSET_FORMATS.indexOf(chunk.terrain.mesh.format)));
  }
  writeHeightGrid(payload, chunk.terrain.heightmap);

  payload.u32(chunk.roads.length);
  for (const road of chunk.roads) writeRoad(payload, road);
  writeAreaList(payload, chunk.buildings);
  writeAreaList(payload, chunk.landuse);
  writeAreaList(payload, chunk.water);

  payload.u32(chunk.props.length);
  for (const prop of chunk.props) {
    payload.string(prop.id);
    payload.tags(prop.tags);
    payload.vec2(prop.position);
  }
  writeNav(payload, chunk.navData);

  const payloadBytes = payload.finish();
  const header = new ByteWriter(24);
  for (const character of TILE_MAGIC) header.u8(character.charCodeAt(0));
  header.u16(TILE_BINARY_VERSION);
  header.u16(0);
  header.u32(payloadBytes.byteLength);
  header.u32(fnv1a(payloadBytes));
  const headerBytes = header.finish();

  const out = new Uint8Array(headerBytes.byteLength + payloadBytes.byteLength);
  out.set(headerBytes, 0);
  out.set(payloadBytes, headerBytes.byteLength);
  return out;
}

function decodePayload(reader: ByteReader): WorldChunk {
  const id = reader.string() as ChunkId;
  reader.i32();
  reader.i32();
  const lodByte = reader.u8();
  if (lodByte > 2) throw new TileDecodeError(`Unknown LOD: ${lodByte}`);
  const lod = lodByte as WorldLod;
  const bounds: BoundsXZ = {
    minX: reader.f64(),
    minZ: reader.f64(),
    maxX: reader.f64(),
    maxZ: reader.f64(),
  };

  const hasMesh = reader.u8() === 1;
  let mesh: AssetRef | null = null;
  if (hasMesh) {
    const url = reader.string();
    const format = ASSET_FORMATS[reader.u8()] ?? "binary";
    mesh = { url, format };
  }
  const heightmap = readHeightGrid(reader, bounds);

  const roadCount = reader.count("road");
  const roads: RoadEdge[] = [];
  for (let index = 0; index < roadCount; index += 1) roads.push(readRoad(reader));
  const buildings = readAreaList(reader);
  const landuse = readAreaList(reader);
  const water = readAreaList(reader);

  const propCount = reader.count("prop");
  const props: GeoPoint[] = [];
  for (let index = 0; index < propCount; index += 1) {
    props.push({ id: reader.string(), tags: reader.tags(), position: reader.vec2() });
  }
  const navData = readNav(reader);
  if (reader.remaining !== 0) {
    throw new TileDecodeError(`Tile has ${reader.remaining} trailing bytes`);
  }

  return {
    id,
    bounds,
    lod,
    terrain: { mesh, heightmap },
    roads,
    buildings,
    landuse,
    water,
    props,
    navData,
  };
}

export function decodeWorldChunk(bytes: Uint8Array): WorldChunk {
  if (bytes.byteLength < 24) throw new TileDecodeError("Tile is too short");
  const magic = new TextDecoder().decode(bytes.subarray(0, 4));
  if (magic !== TILE_MAGIC) throw new TileDecodeError(`Bad tile magic: ${JSON.stringify(magic)}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== TILE_BINARY_VERSION) {
    throw new TileDecodeError(`Unsupported tile version: ${version}`);
  }
  const payloadLength = view.getUint32(8, true);
  const checksum = view.getUint32(12, true);
  if (payloadLength !== bytes.byteLength - 16) {
    throw new TileDecodeError("Tile payload length does not match the header");
  }
  const payload = bytes.subarray(16);
  if (fnv1a(payload) !== checksum) throw new TileDecodeError("Tile checksum mismatch");
  return decodePayload(new ByteReader(payload));
}

export function tileBinaryVersion(): number {
  return TILE_BINARY_VERSION;
}
