import { isRoadworksDeck, roadsBeyond } from "../terrain/roadworks";
import { stairCount } from "./stairs";
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Texture,
} from "three";
import type {
  BoundsXZ,
  RoadClass,
  RoadEdge,
  RoadGraph,
  TerrainSampler,
  Vec2,
  Vec3,
  WorldChunk,
} from "../../contracts";
import { findBridgeApproachGaps, type BridgeApproachGap } from "./graph";
import {
  buildStreetNetwork,
  createRail,
  softenBends,
  sourceWayOf,
  type JunctionArm,
  type RailSample,
  type Street,
  type StreetEnd,
  type StreetJunction,
} from "./network";
import { createPath } from "./polyline";
import { laneBoundaries, roadProfile, SURFACE_COLORS } from "./profile";
import { findRoundaboutRings, inferRoundaboutRings, type RoundaboutRing } from "./roundabouts";
import { applyRoadPaint } from "./paint";
import { createTerrainHeights, type TerrainHeights } from "./terrain";

export interface RoadMeshOptions {
  readonly terrain: TerrainSampler;
  /** Full graph gives seam-crossing junctions and roundabout classification. */
  readonly graph?: RoadGraph;
  readonly markings?: boolean;
  readonly junctionMarkings?: boolean;
  readonly kerbs?: boolean;
  readonly crossings?: boolean;
  readonly roundaboutIslands?: boolean;
  /** Tunnels are under the terrain, so they are omitted by default. */
  readonly includeTunnels?: boolean;
  /** Maximum spacing of terrain-following samples along an edge, in metres. */
  readonly sampleStep?: number;
  readonly surfaceOffset?: number;
  readonly markingLift?: number;
  /** Extra clearance above the terrain kept by a bridge deck. */
  readonly bridgeClearance?: number;
  /** Streamed decks and abutments already share a continuous elevation profile. */
  readonly useSerializedBridgeProfile?: boolean;
  readonly gradeCheckedElevatedWays?: ReadonlySet<string>;
  readonly mappedWidths?: ReadonlyMap<string, number>;
  readonly noLaneMarkings?: ReadonlySet<string>;
  readonly maxJunctionMarkings?: number;
  readonly materials?: RoadMaterials;
}

export function createRoadMaterials(surfacePaint = false, detail?: Texture) {
  const surface = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93 });
  surface.name = "road-surface";
  if (surfacePaint) applyRoadPaint(surface, detail);
  const markings = new MeshStandardMaterial({
    color: 0xf2efe2,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  markings.name = "road-markings";
  const kerbs = new MeshStandardMaterial({ color: 0x9c988f, roughness: 0.92, side: DoubleSide });
  kerbs.name = "road-kerbs";
  const islands = new MeshStandardMaterial({ color: 0x43583b, roughness: 1 });
  islands.name = "roundabout-islands";
  return {
    surface,
    surfacePaint,
    markings,
    kerbs,
    islands,
    dispose() {
      for (const material of [surface, markings, kerbs, islands]) material.dispose();
    },
  };
}

type RoadMaterials = ReturnType<typeof createRoadMaterials>;

export interface RoadMeshMetrics {
  readonly edges: number;
  readonly renderedEdges: number;
  readonly bridgeEdges: number;
  readonly roundaboutEdges: number;
  readonly skippedTunnels: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly surfaceTriangles: number;
  readonly markingTriangles: number;
  readonly kerbTriangles: number;
  readonly islandTriangles: number;
  readonly drawCalls: number;
  /** Lowest vertical gap between a supplied bridge deck and the terrain under it. */
  readonly minBridgeClearance: number;
  readonly buildMs: number;
}

export interface RoadMeshes {
  readonly group: Group;
  readonly surface: Mesh;
  /** Drive surface for decks and approach ramps only, in world coordinates. */
  readonly elevatedDriveSurface: BufferGeometry | null;
  readonly markings: Mesh | null;
  readonly kerbs: Mesh | null;
  readonly islands: Mesh | null;
  readonly metrics: RoadMeshMetrics;
  /** Bridge ends with no same-layer continuation; see README for the data contract. */
  readonly bridgeGaps: readonly BridgeApproachGap[];
  dispose(): void;
}

function coverageBounds(chunk: WorldChunk, margin: number): BoundsXZ {
  return {
    minX: chunk.bounds.minX - margin,
    minZ: chunk.bounds.minZ - margin,
    maxX: chunk.bounds.maxX + margin,
    maxZ: chunk.bounds.maxZ + margin,
  };
}

function inBounds(point: Vec2, bounds: BoundsXZ): boolean {
  return (
    point.x >= bounds.minX &&
    point.x <= bounds.maxX &&
    point.z >= bounds.minZ &&
    point.z <= bounds.maxZ
  );
}

interface Vertex {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Shared by the triangles round this point; each face keeps its own without it. */
  readonly normal?: Vec3;
  /** Marked width of the carriageway here, for the paint shader. */
  readonly painted?: number;
}

type AddQuadOptions = { readonly upward?: boolean; readonly color?: Color };

class GeometryData {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly paint: number[] = [];
  /** Marked lanes and stone finish of the surface being added. */
  brush = { lanes: 0, stone: 0 };
  triangles = 0;

  addTriangle(a: Vertex, b: Vertex, c: Vertex, color?: Color): void {
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-9) return;
    nx /= length;
    ny /= length;
    nz /= length;
    const { lanes, stone } = this.brush;
    for (const vertex of [a, b, c]) {
      const { normal } = vertex;
      this.positions.push(vertex.x, vertex.y, vertex.z);
      if (normal) this.normals.push(normal.x, normal.y, normal.z);
      else this.normals.push(nx, ny, nz);
      this.uvs.push(vertex.u, vertex.v);
      if (color) this.colors.push(vertex.r * color.r, vertex.g * color.g, vertex.b * color.b);
      else this.colors.push(vertex.r, vertex.g, vertex.b);
      const painted = vertex.painted ?? 0;
      this.paint.push(painted, painted ? lanes : 0, stone);
    }
    this.triangles += 1;
  }

  addQuad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, options: AddQuadOptions = {}): void {
    const upward = options.upward ?? true;
    if (upward) {
      const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
      if (cross < 0) {
        this.addTriangle(a, b, c, options.color);
        this.addTriangle(a, c, d, options.color);
        return;
      }
      this.addTriangle(a, d, c, options.color);
      this.addTriangle(a, c, b, options.color);
      return;
    }
    this.addTriangle(a, b, c, options.color);
    this.addTriangle(a, c, d, options.color);
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  isEmpty(): boolean {
    return this.triangles === 0;
  }

  toGeometry(withColors: boolean): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    if (withColors) geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

const RANK: Readonly<Record<RoadClass, number>> = {
  motorway: 10,
  trunk: 9,
  primary: 8,
  secondary: 7,
  tertiary: 6,
  unclassified: 5,
  residential: 4,
  living_street: 3,
  service: 2,
  pedestrian: 1,
  path: 0,
};
const WHITE = new Color(1, 1, 1);
const KERB_WIDTH = 0.2;
const KERB_HEIGHT = 0.14;
const PARAPET_HEIGHT = 0.85;
/** Metres of paving that slope up to the back of a kerb on the ground. */
const KERB_BED = 0.25;
const DECK_DEPTH = 0.9;
/** Metres over which a street on the ground climbs onto a ramp. */
const RAMP_EASE = 18;

function makeVertex(x: number, y: number, z: number, u: number, v: number, color: Color): Vertex {
  return { x, y, z, u, v, r: color.r, g: color.g, b: color.b };
}

function tint(base: Color, x: number, z: number): Color {
  const weathering = Math.sin(x * 0.06 + z * 0.04) * Math.cos(z * 0.08 - x * 0.025);
  return base.clone().multiplyScalar(0.98 + weathering * 0.08);
}

/**
 * Streets that cross at grade share the ground but not a finish. A small step by
 * importance lets the carriageway win instead of flickering through the paving.
 */
function crossingDrop(street: Street): number {
  if (street.elevated) return 0;
  if (street.family === "foot") return 0.022;
  if (street.class === "living_street") return 0.015;
  if (street.class === "service") return 0.008;
  return 0;
}

interface StreetEndShape {
  trim?: number;
  tangent?: Vec2;
  /** Height of the ramp or deck this end joins. */
  level?: number;
  /** Full width to blend to at this end, when it differs from the street's own. */
  width?: number;
  /** Distance over which the width blends, in metres. */
  taper?: number;
}

/** One street's finished surface. Markings, kerbs and junctions read their heights from it. */
interface Strip {
  readonly street: Street;
  readonly points: readonly Vec3[];
  readonly half: number;
  /** Lateral positions across the carriageway as fractions from -1 to 1. */
  readonly spread: readonly number[];
  readonly rowHalfs: readonly number[];
  readonly samples: readonly RailSample[];
  readonly heights: readonly number[][];
  /** Rows that leave the ground to reach a ramp. */
  readonly raised: readonly boolean[];
  readonly deckShift: number;
  readonly startMesh: number;
  readonly endMesh: number;
}

const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

interface GradePoint extends Vec3 {
  readonly fixed: boolean;
  level: number;
}

function easeGrade(rows: GradePoint[][]): void {
  const adjust = (point: GradePoint, delta: number) => {
    if (point.fixed) return;
    point.level = Math.max(point.y - 0.1, Math.min(point.y + 0.3, point.level - delta));
  };
  let changed = false;
  const ease = (a: GradePoint, b: GradePoint, c: GradePoint) => {
    const ux = b.x - a.x;
    const uz = b.z - a.z;
    const vx = c.x - a.x;
    const vz = c.z - a.z;
    const area = ux * vz - uz * vx;
    const dx = (b.level - a.level) * vz - (c.level - a.level) * uz;
    const dz = (c.level - a.level) * ux - (b.level - a.level) * vx;
    const square = dx * dx + dz * dz;
    if (square <= 0.25 * area * area || Math.abs(area) < 1e-6) return;
    const db = dx * vz - dz * vx;
    const dc = dz * ux - dx * uz;
    const da = -db - dc;
    const divisor = (a.fixed ? 0 : da * da) + (b.fixed ? 0 : db * db) + (c.fixed ? 0 : dc * dc);
    if (!divisor) return;
    const amount = (square - 0.45 * Math.abs(area) * Math.sqrt(square)) / divisor;
    adjust(a, amount * da);
    adjust(b, amount * db);
    adjust(c, amount * dc);
    changed = true;
  };
  for (let pass = 0; pass < 5; pass += 1) {
    changed = false;
    for (let row = 1; row < rows.length; row += 1) {
      const a = rows[row - 1]!;
      const b = rows[row]!;
      for (let j = 1; j < a.length; j += 1) {
        ease(a[j - 1]!, b[j - 1]!, b[j]!);
        ease(a[j - 1]!, b[j]!, a[j]!);
      }
    }
    if (!changed) return;
  }
}

/**
 * The ground is a grid of flat triangles, so a crest between two rows of vertices would
 * stick out of the road. Lifts the corners of any panel that dips below the ground.
 */
function clearGround(
  samples: readonly RailSample[],
  rowHalfs: readonly number[],
  spread: readonly number[],
  heights: readonly number[][],
  lift: number,
  terrain: TerrainHeights,
): void {
  const needed = lift * 0.4;
  const last = samples.length - 1;
  const required = heights.map((row) => row.map(() => 0));
  const raise = (row: number, column: number, by: number) => {
    required[row]![column] = Math.max(required[row]![column]!, by);
  };
  for (let row = 1; row <= last; row += 1) {
    const a = samples[row - 1]!;
    const b = samples[row]!;
    // The ends stay put, because junctions and neighbouring streets share them.
    const freeA = row - 1 !== 0;
    const freeB = row !== last;
    if (!freeA && !freeB) continue;
    for (let column = 0; column < spread.length * 2 - 1; column += 1) {
      const left = column >> 1;
      const right = left + (column & 1);
      const fraction = (spread[left]! + spread[right]!) / 2;
      const aOffset = fraction * rowHalfs[row - 1]!;
      const bOffset = fraction * rowHalfs[row]!;
      const levelA = (heights[row - 1]![left]! + heights[row - 1]![right]!) / 2;
      const levelB = (heights[row]![left]! + heights[row]![right]!) / 2;
      let rise = 0;
      for (const t of [0.25, 0.5, 0.75]) {
        const x = a.x + a.sideX * aOffset + (b.x + b.sideX * bOffset - a.x - a.sideX * aOffset) * t;
        const z = a.z + a.sideZ * aOffset + (b.z + b.sideZ * bOffset - a.z - a.sideZ * aOffset) * t;
        const level = levelA + (levelB - levelA) * t;
        const short = terrain.at(x, z, level - lift) + needed - level;
        if (short > 0) rise = Math.max(rise, short / (freeA && freeB ? 1 : freeA ? 1 - t : t));
      }
      if (rise <= 0) continue;
      const by = Math.min(rise, 0.5);
      for (const at of [left, right]) {
        if (freeA) raise(row - 1, at, by);
        if (freeB) raise(row, at, by);
      }
    }
  }
  heights.forEach((row, at) =>
    row.forEach((_, column) => (row[column]! += required[at]![column]!)),
  );
}

function createStrip(
  street: Street,
  start: StreetEndShape | undefined,
  end: StreetEndShape | undefined,
  terrain: TerrainHeights,
  options: RoadMeshOptions,
  stairs: boolean,
): Strip | undefined {
  const step = Math.max(2, options.sampleStep ?? 6);
  const points = street.elevated || stairs || step > 8 ? street.points : softenBends(street.points);
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    length += Math.hypot(b.x - a.x, b.z - a.z);
  }
  const startMesh = start?.trim ?? 0;
  const endMesh = length - (end?.trim ?? 0);
  const samples = createRail(points, step, startMesh, endMesh, start?.tangent, end?.tangent);
  if (samples.length < 2) return undefined;

  const half = street.profile.width / 2;
  const startHalf = (start?.width ?? street.profile.width) / 2;
  const endHalf = (end?.width ?? street.profile.width) / 2;
  const sides = Math.max(
    1,
    Math.ceil(Math.max(half, startHalf, endHalf) / Math.max(3.4, step * 0.6)),
  );
  const spread = Array.from({ length: sides * 2 + 1 }, (_, i) => i / sides - 1);
  const rowHalfs = samples.map(({ distance }) => {
    const near = (shape: StreetEndShape | undefined, gap: number) =>
      shape?.width === undefined ? 0 : 1 - smoothstep(gap / Math.max(1, shape.taper ?? 12));
    return (
      half +
      (startHalf - half) * near(start, distance - startMesh) +
      (endHalf - half) * near(end, endMesh - distance)
    );
  });
  const offset = options.surfaceOffset ?? 0.06;
  const lift = offset - crossingDrop(street);
  let deckShift = 0;
  if (street.bridge && !options.useSerializedBridgeProfile) {
    const clearance = options.bridgeClearance ?? 0;
    for (const { x, y, z } of samples)
      deckShift = Math.max(deckShift, terrain.at(x, z, y) + clearance - y);
  }
  const heights = samples.map((sample, row) =>
    spread.map((fraction) => {
      const deck = sample.y + deckShift + lift;
      if (street.bridge) return deck;
      const out = fraction * rowHalfs[row]!;
      const ground =
        terrain.at(sample.x + sample.sideX * out, sample.z + sample.sideZ * out, sample.y) + lift;
      // A ramp stays clear of the coarse ground it runs along, which can bulge beside it.
      return street.elevated ? Math.max(deck, Math.min(ground, deck + 0.6)) : ground;
    }),
  );
  const raised = samples.map(() => false);
  if (!street.bridge && !stairs) clearGround(samples, rowHalfs, spread, heights, lift, terrain);
  if (!street.elevated && !stairs) {
    // A ramp carries its own height, which the ground beside its foot only comes close to.
    const reach = Math.min(RAMP_EASE, length);
    samples.forEach((sample, row) => {
      for (const [level, gap] of [
        [start?.level, sample.distance],
        [end?.level, length - sample.distance],
      ] as const) {
        if (level === undefined || gap >= reach) continue;
        const ease = 1 - smoothstep(gap / reach);
        heights[row]!.forEach((height, column) => {
          const eased = height + (level + offset - height) * ease;
          heights[row]![column] = Math.max(eased, height - lift * 0.6);
          if (eased - height > 0.02) raised[row] = true;
        });
      }
    });
  }
  return {
    street,
    points,
    half,
    spread,
    rowHalfs,
    samples,
    heights,
    raised,
    deckShift,
    startMesh,
    endMesh,
  };
}

/**
 * The stretches of a street that this tile draws. A street that runs on into the next tile
 * is worked out whole, so both tiles agree on it, and each then draws its own part.
 */
function ownParts(strip: Strip, beyond: ReadonlySet<RoadEdge>): Strip[] {
  const { street, samples } = strip;
  if (!beyond.size || !street.members.some((edge) => beyond.has(edge))) return [strip];
  const nearest = ({ x, z }: Vec2) => {
    let best = 0;
    let gap = Infinity;
    samples.forEach((sample, row) => {
      const away = Math.hypot(sample.x - x, sample.z - z);
      if (away < gap) [best, gap] = [row, away];
    });
    return best;
  };
  const parts: Strip[] = [];
  let index = 0;
  let from = 0;
  street.members.forEach((edge, order) => {
    const mine = !beyond.has(edge);
    const before = street.members[order - 1];
    const next = street.members[order + 1];
    if (mine && (!before || beyond.has(before))) from = before ? nearest(street.points[index]!) : 0;
    index += edge.points.length - 1;
    if (!mine || (next && !beyond.has(next))) return;
    const to = next ? nearest(street.points[index]!) : samples.length - 1;
    if (to <= from) return;
    parts.push({
      ...strip,
      samples: samples.slice(from, to + 1),
      rowHalfs: strip.rowHalfs.slice(from, to + 1),
      heights: strip.heights.slice(from, to + 1),
      raised: strip.raised.slice(from, to + 1),
      startMesh: samples[from]!.distance,
      endMesh: samples[to]!.distance,
    });
  });
  return parts;
}

function heightAcross(strip: Strip, row: number, offset: number): number {
  const { spread } = strip;
  const half = strip.rowHalfs[row]! || 1e-6;
  const heights = strip.heights[row]!;
  const spot =
    ((Math.min(half, Math.max(-half, offset)) + half) / (half * 2)) * (spread.length - 1);
  const low = Math.min(spread.length - 2, Math.floor(spot));
  return heights[low]! + (heights[low + 1]! - heights[low]!) * (spot - low);
}

/** Position on the finished surface. `offset` counts in metres of the street's usual width. */
function onStrip(strip: Strip, distance: number, offset: number): Vec3 {
  const { samples, half, rowHalfs } = strip;
  let row = 0;
  while (row < samples.length - 2 && samples[row + 1]!.distance < distance) row += 1;
  const a = samples[row]!;
  const b = samples[row + 1]!;
  const t = Math.min(1, Math.max(0, (distance - a.distance) / (b.distance - a.distance || 1)));
  const mix = (from: number, to: number) => from + (to - from) * t;
  const aOffset = offset * (rowHalfs[row]! / half);
  const bOffset = offset * (rowHalfs[row + 1]! / half);
  return {
    x: mix(a.x + a.sideX * aOffset, b.x + b.sideX * bOffset),
    y: mix(heightAcross(strip, row, aOffset), heightAcross(strip, row + 1, bOffset)),
    z: mix(a.z + a.sideZ * aOffset, b.z + b.sideZ * bOffset),
  };
}

function stripRows(strip: Strip, marked: boolean): Vertex[][] {
  const { samples, spread, rowHalfs, heights } = strip;
  const base = new Color(SURFACE_COLORS[strip.street.class]);
  const place = (row: number, column: number): GradePoint => {
    const sample = samples[row]!;
    const out = spread[column]! * rowHalfs[row]!;
    return {
      x: sample.x + sample.sideX * out,
      y: heights[row]![column]!,
      level: heights[row]![column]!,
      z: sample.z + sample.sideZ * out,
      fixed: row === 0 || row === samples.length - 1,
    };
  };
  const spots = samples.map((_, row) => spread.map((_, column) => place(row, column)));
  if (!strip.street.bridge && samples.length > 2) {
    easeGrade(spots);
    spots.forEach((line, row) => line.forEach((p, column) => (heights[row]![column] = p.level)));
  }
  return spots.map((line, row) => {
    const { distance } = samples[row]!;
    return line.map((spot, column) => {
      const color = tint(base, spot.x, spot.z);
      const back = (spots[row - 1] ?? line)[column]!;
      const ahead = (spots[row + 1] ?? line)[column]!;
      const left = line[column - 1] ?? spot;
      const right = line[column + 1] ?? spot;
      const [ax, ay, az] = [ahead.x - back.x, ahead.level - back.level, ahead.z - back.z];
      const [bx, by, bz] = [right.x - left.x, right.level - left.level, right.z - left.z];
      const nx = by * az - bz * ay;
      const ny = bz * ax - bx * az;
      const nz = bx * ay - by * ax;
      const size = Math.hypot(nx, ny, nz) * Math.sign(ny) || 1;
      return {
        x: spot.x,
        y: spot.level,
        z: spot.z,
        u: (spread[column]! + 1) / 2,
        v: distance / 8,
        r: color.r,
        g: color.g,
        b: color.b,
        ...(ny ? { normal: { x: nx / size, y: ny / size, z: nz / size } } : {}),
        painted: marked ? rowHalfs[row]! * 2 : 0,
      };
    });
  });
}

/** Adds the surface and returns the triangles of rows that rise to meet a ramp. */
function addStripSurface(data: GeometryData, strip: Strip, marked: boolean): number[] {
  const rows = stripRows(strip, marked);
  const climbing: number[] = [];
  for (let row = 1; row < rows.length; row += 1) {
    const first = data.positions.length;
    for (let column = 1; column < strip.spread.length; column += 1) {
      data.addQuad(
        rows[row - 1]![column - 1]!,
        rows[row]![column - 1]!,
        rows[row]![column]!,
        rows[row - 1]![column]!,
      );
    }
    if (strip.raised[row - 1] || strip.raised[row])
      for (let at = first; at < data.positions.length; at += 1) climbing.push(data.positions[at]!);
  }
  return climbing;
}

/** Answers whether a point lies well inside some carriageway at the same level. */
class CarriagewayIndex {
  private readonly cells = new Map<number, { a: Vec3; b: Vec3; half: number; street: Street }[]>();

  constructor(strips: Iterable<Strip>) {
    for (const { street, points, half, deckShift } of strips) {
      if (street.family !== "drive") continue;
      for (let index = 1; index < points.length; index += 1) {
        const from = points[index - 1]!;
        const to = points[index]!;
        const a = { ...from, y: from.y + deckShift };
        const b = { ...to, y: to.y + deckShift };
        const reach = (value: number) => Math.floor(value / 24);
        for (
          let x = reach(Math.min(a.x, b.x) - half);
          x <= reach(Math.max(a.x, b.x) + half);
          x += 1
        )
          for (
            let z = reach(Math.min(a.z, b.z) - half);
            z <= reach(Math.max(a.z, b.z) + half);
            z += 1
          ) {
            const key = x * 65536 + z;
            const list = this.cells.get(key);
            if (list) list.push({ a, b, half, street });
            else this.cells.set(key, [{ a, b, half, street }]);
          }
      }
    }
  }

  covers({ x, y, z }: Vec3, elevated: boolean, margin: number): boolean {
    const list = this.cells.get(Math.floor(x / 24) * 65536 + Math.floor(z / 24));
    if (!list) return false;
    return list.some(({ a, b, half, street }) => {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.min(
        1,
        Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)),
      );
      if (Math.hypot(a.x + dx * t - x, a.z + dz * t - z) > half - margin) return false;
      // Two ground roads always meet; a deck only counts at its own height.
      return (!elevated && !street.elevated) || Math.abs(a.y + (b.y - a.y) * t - y) < 1.6;
    });
  }
}

/**
 * Splits each stretch into a vertical riser and a tread, keeping the high edge above the
 * sloping terrain. The smooth surface under it, which carries the walker, stays intact.
 */
function addStairs(data: GeometryData, strip: Strip, terrain: TerrainHeights, lift: number) {
  const { street, startMesh, endMesh } = strip;
  const stone = new Color(0xb7aa96);
  const shade = new Color(0.62, 0.59, 0.54);
  const wall = (a: Vertex, b: Vertex, c: Vertex, d: Vertex) =>
    data.addQuad(a, b, c, d, { upward: false, color: shade });
  const section = (distance: number) => {
    const side = (sign: number) => {
      const { x, y, z } = onStrip(strip, distance, sign * strip.half);
      const color = tint(stone, x, z);
      return makeVertex(
        x,
        terrain.at(x, z, y - lift) + lift,
        z,
        (sign + 1) / 2,
        distance / 8,
        color,
      );
    };
    return [side(-1), side(1)] as const;
  };
  let travelled = 0;
  for (const edge of street.members) {
    const path = createPath(edge.points);
    const from = Math.max(startMesh, travelled);
    const to = Math.min(endMesh, travelled + path.length);
    travelled += path.length;
    if (to - from < 0.05) continue;
    const steps = Math.round((stairCount(edge, path) * (to - from)) / path.length);
    const parts = steps || Math.ceil((to - from) / 6);
    let [a, b] = section(from);
    for (let part = 1; part <= parts; part += 1) {
      const [c, d] = section(from + ((to - from) * part) / parts);
      if (steps) {
        const l = Math.max(a.y, c.y);
        const r = Math.max(b.y, d.y);
        const [al, br, cl, dr] = [
          { ...a, y: l },
          { ...b, y: r },
          { ...c, y: l },
          { ...d, y: r },
        ];
        data.addQuad(al, cl, dr, br);
        wall(a, b, br, al);
        wall(d, c, cl, dr);
        wall(c, a, al, cl);
        wall(b, d, dr, br);
      } else data.addQuad(a, c, d, b);
      a = c;
      b = d;
    }
  }
}

function addRect(
  data: GeometryData,
  strip: Strip,
  offset: number,
  start: number,
  end: number,
  width: number,
  lift: number,
): void {
  if (end - start < 1e-3 || width <= 0) return;
  const stops = [start];
  for (const { distance } of strip.samples)
    if (distance > start + 0.05 && distance < end - 0.05) stops.push(distance);
  stops.push(end);
  const corner = (distance: number, side: number) => {
    const point = onStrip(strip, distance, offset + (side * width) / 2);
    return makeVertex(point.x, point.y + lift, point.z, (side + 1) / 2, distance, WHITE);
  };
  for (let index = 1; index < stops.length; index += 1) {
    const [from, to] = [stops[index - 1]!, stops[index]!];
    data.addQuad(corner(from, -1), corner(to, -1), corner(to, 1), corner(from, 1));
  }
}

function addLaneMarkings(data: GeometryData, strip: Strip, lift: number, dividers: boolean): void {
  const { width, laneCount } = strip.street.profile;
  const { startMesh, endMesh } = strip;
  const line = 0.12;
  if (width >= 4.5)
    for (const side of [-1, 1])
      addRect(data, strip, side * (width / 2 - 0.35), startMesh, endMesh, line, lift);
  if (!dividers) return;
  for (const offset of laneBoundaries(width, laneCount)) {
    if (Math.abs(offset) > width / 2 - 0.5) continue;
    for (let at = startMesh; at < endMesh; at += 7.5)
      addRect(data, strip, offset, at, Math.min(endMesh, at + 3), line, lift);
  }
}

/** Vertices across an arm's mouth, ordered by increasing angle round the junction. */
function mouth(arm: JunctionArm, strip: Strip): Vertex[] {
  const row = arm.end === "start" ? 0 : strip.samples.length - 1;
  const sample = strip.samples[row]!;
  const across = strip.spread.map((fraction, column) => {
    const out = fraction * strip.rowHalfs[row]!;
    return makeVertex(
      sample.x + sample.sideX * out,
      strip.heights[row]![column]!,
      sample.z + sample.sideZ * out,
      0.5,
      0,
      WHITE,
    );
  });
  return arm.end === "start" ? across : across.reverse();
}

interface KerbPoint extends Vec3 {
  /** Unit direction away from the carriageway. */
  readonly outX: number;
  readonly outZ: number;
}

type KerbKind = "kerb" | "parapet" | "wall";

/**
 * A kerb bedded in the paving, or the parapet and edge beam of a bridge. Beside a street that stands
 * above the ground the outer face runs down to it as a retaining wall.
 */
function addKerbRun(
  data: GeometryData,
  points: readonly KerbPoint[],
  kind: KerbKind,
  height: number,
  terrain: TerrainHeights,
  hidden: (point: Vec3) => boolean,
): void {
  const base = kind === "parapet" ? -DECK_DEPTH : -0.1;
  const bed = kind === "kerb" ? KERB_BED : 0;
  const spots = points.map((p) => {
    const x = p.x + p.outX * KERB_WIDTH;
    const z = p.z + p.outZ * KERB_WIDTH;
    const foot = kind === "wall" ? Math.min(p.y + base, terrain.at(x, z, p.y) - 0.15) : p.y + base;
    const at = (px: number, y: number, pz: number) => makeVertex(px, y, pz, 0, 0, WHITE);
    return {
      inner: at(p.x, p.y - 0.02, p.z),
      lip: at(p.x, p.y + height, p.z),
      top: at(x, p.y + height, z),
      foot: at(x + p.outX * bed, foot, z + p.outZ * bed),
    };
  });
  const buried = (p: Vec3, q: Vec3) =>
    hidden({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 });
  const straight = (p: Vec3, q: Vec3, r: Vec3) =>
    Math.hypot(q.x - (p.x + r.x) / 2, q.y - (p.y + r.y) / 2, q.z - (p.z + r.z) / 2) < 0.012;
  for (let index = 1; index < points.length; index += 1) {
    const [p, q, r] = [points[index - 1]!, points[index]!, points[index + 1]];
    if (buried(p, q)) continue;
    const a = spots[index - 1]!;
    if (
      r &&
      straight(p, q, r) &&
      straight(a.foot, spots[index]!.foot, spots[index + 1]!.foot) &&
      !hidden(q) &&
      !buried(q, r)
    )
      index += 1;
    const b = spots[index]!;
    if (height > 0) data.addQuad(a.inner, b.inner, b.lip, a.lip, { upward: false });
    data.addQuad(a.lip, b.lip, b.top, a.top);
    data.addQuad(a.top, b.top, b.foot, a.foot, { upward: false });
  }
}

function kerbSide(strip: Strip, side: -1 | 1): KerbPoint[] {
  return strip.samples.map((sample, row) => {
    const length = Math.hypot(sample.sideX, sample.sideZ) || 1;
    const out = strip.rowHalfs[row]! * side;
    return {
      x: sample.x + sample.sideX * out,
      y: heightAcross(strip, row, out),
      z: sample.z + sample.sideZ * out,
      outX: (sample.sideX / length) * side,
      outZ: (sample.sideZ / length) * side,
    };
  });
}

/** Kerb style of a street, or nothing for a path that lies on the ground. */
function edging(street: Street): { kind: KerbKind; height: number } | undefined {
  if (street.bridge) return { kind: "parapet", height: PARAPET_HEIGHT };
  const height = street.profile.hasKerbs ? KERB_HEIGHT : 0;
  if (street.elevated) return { kind: "wall", height };
  return height ? { kind: "kerb", height } : undefined;
}

interface JunctionContext {
  readonly surface: GeometryData;
  readonly kerbs: GeometryData | undefined;
  readonly strips: ReadonlyMap<Street, Strip>;
  readonly terrain: TerrainHeights;
  readonly index: CarriagewayIndex;
  readonly offset: number;
  /** Distant tiles get one ring and straight corners. */
  readonly coarse: boolean;
}

/** Fills the space between the mouths of the streets that meet, with rounded kerbs. */
function addJunction(junction: StreetJunction, context: JunctionContext): void {
  const { surface, kerbs, strips, terrain, index, offset, coarse } = context;
  const arms = junction.arms.map((arm) => ({ arm, strip: strips.get(arm.street) }));
  if (arms.some(({ strip }) => !strip)) return;
  const elevated = junction.arms.some(({ street }) => street.elevated);
  const lead = junction.arms.reduce((best, arm) =>
    RANK[arm.street.class] > RANK[best.street.class] ? arm : best,
  ).street;
  const base = new Color(SURFACE_COLORS[lead.class]);
  surface.brush = { lanes: 0, stone: Number(lead.profile.surface === "calcada") };
  const lift = offset - Math.min(...junction.arms.map(({ street }) => crossingDrop(street)));
  const ground = (x: number, z: number, fallback: number) =>
    elevated ? fallback : terrain.at(x, z, fallback - lift) + lift;

  const outline: Vertex[] = [];
  junction.corners.forEach((corner, order) => {
    const from = arms[order]!;
    const to = arms[(order + 1) % arms.length]!;
    const own = mouth(from.arm, from.strip!);
    outline.push(...own);
    const a = own[own.length - 1]!;
    const b = mouth(to.arm, to.strip!)[0]!;
    const curve: Vertex[] = [];
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    let sweep = to.arm.angle - from.arm.angle;
    if (sweep <= 0) sweep += Math.PI * 2;
    if (sweep > Math.PI + 0.04) {
      const turn = sweep - Math.PI;
      const steps = Math.ceil(turn / (Math.PI / 4));
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        const angle = from.arm.angle + Math.PI / 2 + turn * t;
        const radius = from.arm.half + (to.arm.half - from.arm.half) * t;
        const x = junction.position.x + Math.cos(angle) * radius;
        const z = junction.position.z + Math.sin(angle) * radius;
        curve.push(makeVertex(x, ground(x, z, a.y + (b.y - a.y) * t), z, 0.5, 0, WHITE));
      }
    } else if (span > 0.3) {
      const steps =
        corner.control && !coarse
          ? Math.min(5, Math.max(2, Math.ceil(span / 1.6)))
          : Math.ceil(span / 5);
      const middle = corner.control ?? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      for (let step = 1; step < steps; step += 1) {
        const t = step / steps;
        const s = 1 - t;
        const x = s * s * a.x + 2 * s * t * middle.x + t * t * b.x;
        const z = s * s * a.z + 2 * s * t * middle.z + t * t * b.z;
        curve.push(makeVertex(x, ground(x, z, a.y + (b.y - a.y) * t), z, 0.5, 0, WHITE));
      }
    }
    outline.push(...curve);
    if (!kerbs || span < 0.05) return;
    const [first, second] = [edging(from.arm.street), edging(to.arm.street)];
    if (!first || !second) return;
    const line = [a, ...curve, b];
    const run = line.map(({ x, y, z }, position) => {
      const before = line[Math.max(0, position - 1)]!;
      const after = line[Math.min(line.length - 1, position + 1)]!;
      const [dx, dz] = [after.x - before.x, after.z - before.z];
      const length = Math.hypot(dx, dz) || 1;
      // The outline turns by increasing angle, so outwards is to its right.
      return { x, y, z, outX: dz / length, outZ: -dx / length };
    });
    const both = first.kind === second.kind ? first.kind : elevated ? "wall" : "kerb";
    addKerbRun(kerbs, run, both, Math.min(first.height, second.height), terrain, (point) =>
      index.covers(point, elevated, 0.25),
    );
  });
  if (outline.length < 3) return;

  const { x: cx, z: cz } = junction.position;
  const mean = outline.reduce((sum, { y }) => sum + y, 0) / outline.length;
  const reach = Math.max(...outline.map(({ x, z }) => Math.hypot(x - cx, z - cz)));
  const rings = coarse ? 1 : Math.max(1, Math.min(5, Math.ceil(reach / 5)));
  const spokes = outline.map((point) =>
    Array.from({ length: rings + 1 }, (_, ring) => {
      const t = ring / rings;
      const x = cx + (point.x - cx) * t;
      const z = cz + (point.z - cz) * t;
      const y = ring === rings ? point.y : ground(x, z, mean + (point.y - mean) * t);
      return { x, y, z, level: y, fixed: ring === rings || ring === 0 };
    }),
  );
  // The ground can rise between two rings. Lift whatever it would come through; the
  // outer edge stays put, because the streets are joined to it.
  const rise = spokes.map((spoke) => spoke.map(() => 0));
  let hubRise = 0;
  spokes.forEach((spoke, order) => {
    const beside = (order + 1) % spokes.length;
    for (let ring = 1; ring <= rings; ring += 1) {
      const inner = spoke[ring - 1]!;
      const outer = spoke[ring]!;
      const far = spokes[beside]![ring]!;
      for (const [p, q] of [
        [inner, far],
        [outer, far],
        [inner, outer],
      ] as const) {
        const level = (p.y + q.y) / 2;
        const short =
          terrain.at((p.x + q.x) / 2, (p.z + q.z) / 2, level - lift) + lift * 0.4 - level;
        if (short <= 0) continue;
        const by = Math.min(short * (ring === rings ? 2 : 1), 0.4);
        for (const at of [order, beside])
          for (const row of [ring - 1, ring])
            if (row < rings) rise[at]![row] = Math.max(rise[at]![row]!, by);
        if (ring === 1) hubRise = Math.max(hubRise, by);
      }
    }
  });
  spokes.forEach((line, i) =>
    line.forEach((p, ring) => (p.level += ring ? rise[i]![ring]! : hubRise)),
  );
  if (rings > 1) easeGrade([...spokes, spokes[0]!]);
  const place = (order: number, ring: number): Vertex => {
    const at = order % spokes.length;
    const { x, level, z } = spokes[at]![ring]!;
    return makeVertex(x, level, z, 0.5, 0, tint(base, x, z));
  };
  const facingUp = (a: Vertex, b: Vertex, c: Vertex) => {
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    // Leaves out slivers narrower than 3 cm between two arms that all but touch.
    const longest = Math.max(
      Math.hypot(b.x - a.x, b.z - a.z),
      Math.hypot(c.x - b.x, c.z - b.z),
      Math.hypot(a.x - c.x, a.z - c.z),
    );
    if (Math.abs(cross) < 0.03 * longest) return;
    if (cross < 0) surface.addTriangle(a, b, c);
    else surface.addTriangle(a, c, b);
  };
  outline.forEach((point, order) => {
    const next = outline[(order + 1) % outline.length]!;
    if (Math.hypot(point.x - next.x, point.z - next.z) < 0.02) return;
    for (let ring = 1; ring <= rings; ring += 1) {
      const inner = place(order, ring - 1);
      const outer = place(order + 1, ring);
      facingUp(inner, place(order, ring), outer);
      if (ring > 1) facingUp(inner, outer, place(order + 1, ring - 1));
    }
  });
}

/** True when traffic on this arm drives towards the junction. */
function arrives({ street, end }: JunctionArm): boolean {
  return street.oneway === "both" || (end === "end") === (street.oneway === "forward");
}

/** Crossings, stop bars and roundabout give-way lines. Returns the arms it marked. */
function addJunctionMarkings(
  data: GeometryData,
  arms: readonly JunctionArm[],
  roundabout: boolean,
  strips: ReadonlyMap<Street, Strip>,
  options: RoadMeshOptions,
): number {
  const lift = options.markingLift ?? 0.025;
  let drawn = 0;
  let zebra = false;
  for (const arm of arms) {
    const strip = strips.get(arm.street);
    if (!strip || strip.endMesh - strip.startMesh < 5 || !arrives(arm)) continue;
    const { half } = strip;
    const base = arm.end === "start" ? strip.startMesh : strip.endMesh;
    const inwards = arm.end === "start" ? 1 : -1;
    const band = (from: number, to: number, offset: number, width: number) => {
      const [a, b] = [base + inwards * from, base + inwards * to];
      addRect(data, strip, offset, Math.min(a, b), Math.max(a, b), width, lift);
    };
    drawn += 1;
    if (roundabout) {
      // Portuguese roundabout entries use a dashed give-way line.
      for (let at = -half + 0.65; at < half - 0.15; at += 0.9) band(0.4, 0.7, at, 0.5);
      continue;
    }
    const crossable =
      RANK[arm.street.class] >= RANK.living_street && RANK[arm.street.class] <= RANK.secondary;
    const crossing =
      !zebra && crossable && options.crossings !== false && strip.endMesh - strip.startMesh > 9.6;
    if (crossing) {
      zebra = true;
      for (let at = -half + 0.7; at + 0.25 <= half - 0.35; at += 1.05) band(0.6, 3.2, at, 0.5);
    }
    band(crossing ? 4.2 : 0.6, crossing ? 4.55 : 0.95, 0, half * 2 - 0.5);
  }
  return drawn;
}

function addPiers(data: GeometryData, strip: Strip, terrain: TerrainHeights): void {
  const { half, samples, startMesh, endMesh } = strip;
  // Closes the deck from below, so an overpass is not a sheet of paper.
  const under = (row: number, side: number) => {
    const sample = samples[row]!;
    const out = strip.rowHalfs[row]! * side;
    const length = Math.hypot(sample.sideX, sample.sideZ) || 1;
    return makeVertex(
      sample.x + sample.sideX * out + (sample.sideX / length) * KERB_WIDTH * side,
      heightAcross(strip, row, 0) - DECK_DEPTH,
      sample.z + sample.sideZ * out + (sample.sideZ / length) * KERB_WIDTH * side,
      0,
      0,
      WHITE,
    );
  };
  for (let row = 1; row < samples.length; row += 1)
    data.addQuad(under(row - 1, -1), under(row - 1, 1), under(row, 1), under(row, -1), {
      upward: false,
    });
  if (endMesh - startMesh < 60) return;
  for (let distance = startMesh + 30; distance < endMesh - 15; distance += 40) {
    for (const lateral of [-half * 0.55, half * 0.55]) {
      const column = onStrip(strip, distance, lateral);
      const top = column.y - 0.35;
      const bottom = terrain.at(column.x, column.z, column.y) - 1;
      if (top - bottom < 0.5) continue;
      const size = 1.05;
      const corners = [
        [-size, -size],
        [size, -size],
        [size, size],
        [-size, size],
      ] as const;
      corners.forEach(([ax, az], side) => {
        const [bx, bz] = corners[(side + 1) % 4]!;
        const at = (dx: number, y: number, dz: number) =>
          makeVertex(column.x + dx, y, column.z + dz, 0, 0, WHITE);
        data.addQuad(at(ax, bottom, az), at(bx, bottom, bz), at(bx, top, bz), at(ax, top, az), {
          upward: false,
        });
      });
    }
  }
}

function addIslands(
  data: GeometryData,
  ring: RoundaboutRing,
  edges: readonly RoadEdge[],
  options: RoadMeshOptions,
): void {
  let maxWidth = 0;
  for (const edge of edges) {
    if (!ring.edgeIds.includes(edge.id)) continue;
    maxWidth = Math.max(maxWidth, roadProfile(edge).width);
  }
  const radius = ring.radius - maxWidth / 2 - 1.1;
  if (radius < 2.5) return;
  const centerY = ring.y + (options.surfaceOffset ?? 0.06) + 0.14;
  const color = new Color(0x43583b);
  const segments = 32;
  const hub = makeVertex(ring.center.x, centerY, ring.center.z, 0.5, 0.5, color);
  let previous = makeVertex(
    ring.center.x + radius,
    centerY,
    ring.center.z,
    1,
    0,
    tint(color, ring.center.x + radius, ring.center.z),
  );
  for (let index = 1; index <= segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    const x = ring.center.x + Math.cos(angle) * radius;
    const z = ring.center.z + Math.sin(angle) * radius;
    const current = makeVertex(
      x,
      centerY,
      z,
      0.5 + Math.cos(angle) * 0.5,
      0.5 + Math.sin(angle) * 0.5,
      tint(color, x, z),
    );
    data.addTriangle(hub, previous, current);
    previous = current;
  }
}

/** Like `inBounds`, but a point on a shared line belongs to one tile only. */
function holds({ minX, minZ, maxX, maxZ }: BoundsXZ, { x, z }: Vec2): boolean {
  return x >= minX && x < maxX && z >= minZ && z < maxZ;
}

/**
 * Builds drivable road meshes for one chunk. The extract's short pieces are joined into
 * streets, which stop short of each junction so one surface can fill it. Ground roads
 * follow the injected terrain sampler; bridge and viaduct decks stay planar across their
 * width and use the elevations serialized on the edge, so a deck never inherits the river
 * bed or the road underneath it.
 */
export function buildRoadMeshes(chunk: WorldChunk, options: RoadMeshOptions): RoadMeshes {
  const started = performance.now();
  const materials = options.materials ?? createRoadMaterials();
  const surfaceData = new GeometryData();
  const elevatedPositions: number[] = [];
  const markingData = new GeometryData();
  const kerbData = new GeometryData();
  const islandData = new GeometryData();
  let minBridgeClearance = Number.POSITIVE_INFINITY;

  const open = chunk.roads.filter((edge) => !edge.tunnel || options.includeTunnels);
  const known = new Set(open.map(({ id }) => id));
  const beyond = new Set(roadsBeyond(chunk.roads).filter(({ id }) => !known.has(id)));
  const terrain = createTerrainHeights(options.terrain, chunk.bounds, beyond.size > 0);
  const rings = options.graph ? findRoundaboutRings(options.graph) : inferRoundaboutRings(open);
  const ringEdgeIds = new Set(rings.flatMap((ring) => ring.edgeIds));
  const ringNodes = new Set(rings.flatMap((ring) => ring.nodeIds));
  const isStairs = (edge: RoadEdge) => stairCount(edge, createPath(edge.points)) > 0;
  const undivided = (way: string | undefined) => !!way && !!options.noLaneMarkings?.has(way);
  const network = buildStreetNetwork(
    beyond.size ? [...open, ...beyond] : open,
    (edge) => roadProfile(edge, options.mappedWidths?.get(sourceWayOf(edge) ?? "")),
    (edge) => `${undivided(sourceWayOf(edge))}|${isStairs(edge)}`,
  );

  const ends = new Map<string, StreetEndShape>();
  const shapeOf = (street: Street, end: StreetEnd): StreetEndShape => {
    const key = `${street.id}|${end}`;
    let shape = ends.get(key);
    if (!shape) ends.set(key, (shape = {}));
    return shape;
  };
  for (const { arms } of network.junctions)
    for (const { street, end, trim } of arms) shapeOf(street, end).trim = trim;
  for (const { street, end, tangent, width, taper } of network.seams)
    Object.assign(shapeOf(street, end), { tangent, width, taper });
  const decks = new Map<string, number>();
  for (const { elevated, startNode, endNode, points } of network.streets)
    if (elevated) decks.set(startNode, points[0]!.y).set(endNode, points.at(-1)!.y);
  if (decks.size)
    for (const street of network.streets) {
      if (street.elevated) continue;
      for (const [end, node] of [
        ["start", street.startNode],
        ["end", street.endNode],
      ] as const) {
        const level = decks.get(node);
        if (level !== undefined) shapeOf(street, end).level = level;
      }
    }

  const strips = new Map<Street, Strip>();
  const stairs = new Set<Street>();
  for (const street of network.streets) {
    const flight = street.members.some(isStairs);
    if (flight) stairs.add(street);
    const strip = createStrip(
      street,
      ends.get(`${street.id}|start`),
      ends.get(`${street.id}|end`),
      terrain,
      options,
      flight,
    );
    if (strip) strips.set(street, strip);
  }
  const offset = options.surfaceOffset ?? 0.06;
  const index = new CarriagewayIndex(strips.values());
  const kerbTarget = options.kerbs === false ? undefined : kerbData;
  const drivable = ({ elevated, members, sourceWay }: Street) =>
    elevated &&
    (members.every(isRoadworksDeck) ||
      (!!sourceWay && !!options.gradeCheckedElevatedWays?.has(sourceWay)));
  const carry = (from: number) => {
    for (let at = from; at < surfaceData.positions.length; at += 1)
      elevatedPositions.push(surfaceData.positions[at]!);
  };

  for (const strip of [...strips.values()].flatMap((strip) => ownParts(strip, beyond))) {
    const { street } = strip;
    const first = surfaceData.positions.length;
    const marked = options.markings !== false && street.profile.marked;
    const dividers = !undivided(street.sourceWay);
    surfaceData.brush = {
      lanes: dividers ? street.profile.laneCount : 0,
      stone: Number(stairs.has(street) || street.profile.surface === "calcada"),
    };
    if (stairs.has(street)) addStairs(surfaceData, strip, terrain, offset - crossingDrop(street));
    else {
      const climbing = addStripSurface(surfaceData, strip, marked && materials.surfacePaint);
      if (drivable(street)) carry(first);
      else for (const value of climbing) elevatedPositions.push(value);
    }
    if (marked && !materials.surfacePaint)
      addLaneMarkings(markingData, strip, options.markingLift ?? 0.025, dividers);
    if (street.bridge) {
      for (const { x, y, z } of strip.samples) {
        const deck = y + strip.deckShift;
        minBridgeClearance = Math.min(minBridgeClearance, deck - terrain.at(x, z, deck));
      }
      addPiers(kerbData, strip, terrain);
    }
    const edge = edging(street);
    if (kerbTarget && edge)
      for (const side of [-1, 1] as const)
        addKerbRun(kerbTarget, kerbSide(strip, side), edge.kind, edge.height, terrain, (point) =>
          index.covers(point, street.elevated, 0.25),
        );
  }

  let marked = 0;
  const markJunctions = options.markings !== false && options.junctionMarkings !== false;
  const bounds = coverageBounds(chunk, 2);
  const coarse = (options.sampleStep ?? 6) > 8;
  for (const junction of network.junctions) {
    // The tile that holds the junction draws it; the other only makes room.
    const shared = junction.arms.some(({ street }) => street.members.some((e) => beyond.has(e)));
    if (shared && !holds(chunk.bounds, junction.position)) continue;
    const first = surfaceData.positions.length;
    addJunction(junction, {
      surface: surfaceData,
      kerbs: kerbTarget,
      strips,
      terrain,
      index,
      offset,
      coarse,
    });
    if (junction.arms.some(({ street }) => drivable(street))) carry(first);
    if (!markJunctions || junction.family !== "drive") continue;
    if (marked >= (options.maxJunctionMarkings ?? 160) || !inBounds(junction.position, bounds))
      continue;
    const roundabout = ringNodes.has(junction.nodeId);
    const outside = junction.arms.filter(
      ({ street }) => !roundabout || !street.members.some(({ id }) => ringEdgeIds.has(id)),
    );
    marked += addJunctionMarkings(markingData, outside, roundabout, strips, options);
  }

  if (options.roundaboutIslands !== false && options.graph) {
    for (const ring of rings) {
      if (!inBounds(ring.center, chunk.bounds)) continue;
      addIslands(islandData, ring, open, options);
    }
  }

  const group = new Group();
  group.name = `roads:${chunk.id}`;
  const roadGeometry = surfaceData.toGeometry(true);
  if (materials.surfacePaint)
    roadGeometry.setAttribute("roadPaint", new Float32BufferAttribute(surfaceData.paint, 3));
  const surface = new Mesh(roadGeometry, materials.surface);
  const elevatedDriveSurface = elevatedPositions.length
    ? new BufferGeometry().setAttribute(
        "position",
        new Float32BufferAttribute(elevatedPositions, 3),
      )
    : null;
  surface.name = "road-surface";
  surface.receiveShadow = true;
  group.add(surface);

  let markings: Mesh | null = null;
  if (!markingData.isEmpty()) {
    markings = new Mesh(markingData.toGeometry(false), materials.markings);
    markings.name = "road-markings";
    group.add(markings);
  }

  let kerbs: Mesh | null = null;
  if (!kerbData.isEmpty()) {
    kerbs = new Mesh(kerbData.toGeometry(false), materials.kerbs);
    kerbs.name = "road-kerbs";
    kerbs.receiveShadow = true;
    group.add(kerbs);
  }

  let islands: Mesh | null = null;
  if (!islandData.isEmpty()) {
    islands = new Mesh(islandData.toGeometry(false), materials.islands);
    islands.name = "roundabout-islands";
    islands.receiveShadow = true;
    group.add(islands);
  }

  const vertices =
    surfaceData.vertexCount +
    markingData.vertexCount +
    kerbData.vertexCount +
    islandData.vertexCount;
  const triangles =
    surfaceData.triangles + markingData.triangles + kerbData.triangles + islandData.triangles;

  const metrics: RoadMeshMetrics = {
    edges: chunk.roads.length,
    renderedEdges: open.length,
    bridgeEdges: open.filter(({ bridge }) => bridge).length,
    roundaboutEdges: open.filter(({ id }) => ringEdgeIds.has(id)).length,
    skippedTunnels: chunk.roads.length - open.length,
    vertices,
    triangles,
    surfaceTriangles: surfaceData.triangles,
    markingTriangles: markingData.triangles,
    kerbTriangles: kerbData.triangles,
    islandTriangles: islandData.triangles,
    drawCalls: group.children.length,
    minBridgeClearance: minBridgeClearance === Number.POSITIVE_INFINITY ? 0 : minBridgeClearance,
    buildMs: performance.now() - started,
  };

  const bridgeGaps = options.graph ? findBridgeApproachGaps(options.graph) : [];

  return {
    group,
    surface,
    elevatedDriveSurface,
    markings,
    kerbs,
    islands,
    metrics,
    bridgeGaps,
    dispose() {
      elevatedDriveSurface?.dispose();
      for (const child of group.children) {
        if (!(child instanceof Mesh)) continue;
        child.geometry.dispose();
      }
      if (!options.materials) materials.dispose();
      group.clear();
    },
  };
}
