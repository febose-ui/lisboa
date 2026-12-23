import { streetUniforms, STREET_SURFACES } from "../street-surfaces";
import { AUGUSTA_INLAY } from "../terrain/material";
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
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
  type StreetJunction,
  type StreetSeam,
} from "./network";
import { laneBoundaries, roadProfile, SURFACE_COLORS } from "./profile";
import { findRoundaboutRings, inferRoundaboutRings } from "./roundabouts";
import { isRoadworksDeck } from "../terrain/roadworks";
import { createTerrainHeights, type TerrainHeights } from "./terrain";

/** Tiles that meet in the middle of Praça do Comércio. */
const SQUARE_TILES = new Set(["-1,-1", "0,-1", "-1,0", "0,0"]);
/** Same outline as `nearSquare` in the terrain shader. */
const SQUARE_FOOTWAYS = `
      vec2 paved=mat2(.991,-.134,.134,.991)*streetPoint.xz;
      if(cobbled>.9&&max(abs(paved.x),abs(paved.y-10.))<67.)discard;`;

/**
 * `lane` holds the lane coordinate (negative inside a junction) and the metres
 * left to the kerb: tyres polish two tracks per lane and grit gathers in the gutter.
 */
const ROAD_WEAR = `
  float roadWear(vec2 p,vec2 lane){
    float across=fract(lane.x);
    vec2 wheel=vec2(across-.24,across-.76)/.13;
    float tracks=exp(-wheel.x*wheel.x)+exp(-wheel.y*wheel.y);
    float open=step(0.,lane.x)*(1.-smoothstep(.12,.5,fwidth(lane.x)));
    float drift=texture2D(uTar,p*.031).g*2.2+.35;
    float gutter=1.-smoothstep(0.,.55,lane.y);
    return 1.+open*(tracks-.5)*.17*drift-gutter*.2;
  }
`;

export interface RoadMeshOptions {
  readonly augustaPaving?: boolean;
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
  /**
   * Street pieces from the tiles beside this one, for junctions close to the
   * line. They shape this tile's streets and junctions but are not drawn.
   */
  readonly beyond?: readonly RoadEdge[];
}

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

interface Vertex {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

type AddQuadOptions = { readonly upward?: boolean; readonly color?: Color };

class GeometryData {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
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
    const tint = color ?? new Color(1, 1, 1);
    for (const vertex of [a, b, c]) {
      this.positions.push(vertex.x, vertex.y, vertex.z);
      this.normals.push(nx, ny, nz);
      this.uvs.push(vertex.u, vertex.v);
      this.colors.push(vertex.r * tint.r, vertex.g * tint.g, vertex.b * tint.b);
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

  /** Shares one normal between triangles that meet at a point. */
  smooth(): void {
    const sums = new Map<string, [number, number, number]>();
    const keys: string[] = [];
    for (let i = 0; i < this.positions.length; i += 3) {
      const key = `${Math.round(this.positions[i]! * 50)},${Math.round(this.positions[i + 1]! * 20)},${Math.round(this.positions[i + 2]! * 50)}`;
      keys.push(key);
      const sum = sums.get(key);
      if (sum) {
        sum[0] += this.normals[i]!;
        sum[1] += this.normals[i + 1]!;
        sum[2] += this.normals[i + 2]!;
      } else sums.set(key, [this.normals[i]!, this.normals[i + 1]!, this.normals[i + 2]!]);
    }
    keys.forEach((key, index) => {
      const sum = sums.get(key)!;
      const length = Math.hypot(...sum) || 1;
      for (let axis = 0; axis < 3; axis += 1) this.normals[index * 3 + axis] = sum[axis]! / length;
    });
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
const KERB_HEIGHT = 0.11;
const PARAPET_HEIGHT = 0.85;
/** Metres over which a street climbs onto a ramp. */
const RAMP_EASE = 18;

function makeVertex(x: number, y: number, z: number, u: number, v: number, color: Color): Vertex {
  return { x, y, z, u, v, r: color.r, g: color.g, b: color.b };
}

function tint(base: Color, x: number, z: number): Color {
  const hash = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  const noise = hash - Math.floor(hash);
  return base.clone().multiplyScalar(0.95 + noise * 0.08);
}

/**
 * Streets that cross at grade share the ground but not a colour. A small step
 * by importance lets the carriageway win cleanly instead of flickering through
 * the paving it crosses.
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
  /** Meets a ramp or deck here, so finish at the surveyed height. */
  level?: boolean;
  /** Full width to blend to at this end, when it differs from the street's own. */
  width?: number;
  /** Distance over which the width blends, in metres. */
  taper?: number;
}

/** One street's finished surface. Markings and kerbs read their heights from it. */
interface Strip {
  readonly street: Street;
  readonly order: number;
  readonly half: number;
  /** Lateral positions across the carriageway as fractions from -1 to 1. */
  readonly spread: readonly number[];
  /** Half-width of the carriageway at each sample row. */
  readonly rowHalfs: readonly number[];
  readonly samples: readonly RailSample[];
  readonly heights: readonly (readonly number[])[];
  readonly deckShift: number;
  readonly startMesh: number;
  readonly endMesh: number;
  /** Stretch left for lane markings once crossings have taken their share. */
  markFrom: number;
  markTo: number;
}

/**
 * A crease in the terrain between two rows of vertices would stick out of the
 * road. Lift the corners of any panel whose middle sits below the ground.
 */
function clearGround(
  samples: readonly RailSample[],
  rowHalfs: readonly number[],
  spread: readonly number[],
  heights: number[][],
  lift: number,
  terrain: TerrainHeights,
): void {
  const needed = lift * 0.4;
  const last = samples.length - 1;
  const required = heights.map((row) => row.map(() => 0));
  for (let row = 1; row < samples.length; row += 1) {
    const a = samples[row - 1]!;
    const b = samples[row]!;
    const aHalf = rowHalfs[row - 1]!;
    const bHalf = rowHalfs[row]!;
    const freeA = row - 1 !== 0 && row - 1 !== last;
    const freeB = row !== 0 && row !== last;
    if (!freeA && !freeB) continue;
    for (let column = 1; column < spread.length; column += 1) {
      const fraction = (spread[column - 1]! + spread[column]!) / 2;
      const aOffset = fraction * aHalf;
      const bOffset = fraction * bHalf;
      const ax = a.x + a.sideX * aOffset;
      const az = a.z + a.sideZ * aOffset;
      const bx = b.x + b.sideX * bOffset;
      const bz = b.z + b.sideZ * bOffset;
      const levelA = (heights[row - 1]![column - 1]! + heights[row - 1]![column]!) / 2;
      const levelB = (heights[row]![column - 1]! + heights[row]![column]!) / 2;
      let rise = 0;
      // Sample along the panel: a convex rise near a pinned street end needs a
      // larger lift on the free row to keep the whole triangle above ground.
      for (const t of [0.25, 0.5, 0.75]) {
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const level = levelA + (levelB - levelA) * t;
        const short = terrain.at(x, z, level - lift) + needed - level;
        if (short <= 0) continue;
        const share = freeA && freeB ? 1 : freeA ? 1 - t : t;
        rise = Math.max(rise, short / share);
      }
      if (rise <= 0) continue;
      const liftBy = Math.min(rise, 0.5);
      if (freeA) {
        required[row - 1]![column - 1] = Math.max(required[row - 1]![column - 1]!, liftBy);
        required[row - 1]![column] = Math.max(required[row - 1]![column]!, liftBy);
      }
      if (freeB) {
        required[row]![column - 1] = Math.max(required[row]![column - 1]!, liftBy);
        required[row]![column] = Math.max(required[row]![column]!, liftBy);
      }
    }
  }
  // Ease the lift along the street so a single high panel does not become a
  // step between rows. Taking the max keeps every panel above the ground.
  for (let column = 0; column < spread.length; column += 1) {
    for (let row = 1; row < samples.length - 1; row += 1) {
      const average =
        (required[row - 1]![column]! + required[row]![column]! + required[row + 1]![column]!) / 3;
      required[row]![column] = Math.max(required[row]![column]!, average);
    }
  }
  for (let row = 0; row < samples.length; row += 1) {
    for (let column = 0; column < spread.length; column += 1) {
      heights[row]![column]! += required[row]![column]!;
    }
  }
}

function createStrip(
  street: Street,
  order: number,
  ends: ReadonlyMap<string, StreetEndShape>,
  terrain: TerrainHeights,
  options: RoadMeshOptions,
): Strip | undefined {
  const step = Math.max(2, options.sampleStep ?? 5);
  const points = street.elevated ? street.points : softenBends(street.points);
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    length += Math.hypot(
      points[index]!.x - points[index - 1]!.x,
      points[index]!.z - points[index - 1]!.z,
    );
  }
  const start = ends.get(`${street.id}|start`);
  const end = ends.get(`${street.id}|end`);
  const startMesh = start?.trim ?? 0;
  const endMesh = length - (end?.trim ?? 0);
  const samples = createRail(points, step, startMesh, endMesh, start?.tangent, end?.tangent);
  if (samples.length < 2) return undefined;

  const half = street.profile.width / 2;
  const startHalf = start?.width !== undefined ? start.width / 2 : half;
  const endHalf = end?.width !== undefined ? end.width / 2 : half;
  const widest = Math.max(half, startHalf, endHalf);
  const sides = Math.max(1, Math.ceil(widest / Math.max(2.4, step * 0.55)));
  const spread = Array.from({ length: sides * 2 + 1 }, (_, i) => i / sides - 1);
  const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const startTaper = Math.max(1, start?.taper ?? 12);
  const endTaper = Math.max(1, end?.taper ?? 12);
  const rowHalfs = samples.map((sample) => {
    const fromStart = sample.distance - startMesh;
    const fromEnd = endMesh - sample.distance;
    const startWeight = start?.width !== undefined ? 1 - smooth(fromStart / startTaper) : 0;
    const endWeight = end?.width !== undefined ? 1 - smooth(fromEnd / endTaper) : 0;
    const weight = startWeight + endWeight;
    if (weight <= 0) return half;
    const target = (startWeight * startHalf + endWeight * endHalf) / weight;
    return half + (target - half) * Math.min(1, weight);
  });
  const lift = (options.surfaceOffset ?? 0.06) - crossingDrop(street);
  let deckShift = 0;
  if (street.bridge && !options.useSerializedBridgeProfile) {
    const clearance = options.bridgeClearance ?? 0;
    for (const sample of samples) {
      const ground = terrain.at(sample.x, sample.z, sample.y);
      deckShift = Math.max(deckShift, ground + clearance - sample.y);
    }
  }
  const heights = samples.map((sample, row) =>
    spread.map((fraction) => {
      const offset = fraction * rowHalfs[row]!;
      return street.elevated
        ? sample.y + deckShift + lift
        : terrain.at(sample.x + sample.sideX * offset, sample.z + sample.sideZ * offset, sample.y) +
            lift;
    }),
  );
  if (!street.elevated) {
    clearGround(samples, rowHalfs, spread, heights, lift, terrain);
    // Ramps carry surveyed heights and the ground is a coarse grid, so the two
    // disagree where they meet. Ease the ground-level street onto the ramp.
    const reach = Math.min(RAMP_EASE, length);
    samples.forEach((sample, row) => {
      const gap = Math.min(
        start?.level ? sample.distance : Infinity,
        end?.level ? length - sample.distance : Infinity,
      );
      if (gap >= reach) return;
      const t = gap / reach;
      const ease = 1 - t * t * (3 - 2 * t);
      heights[row]!.forEach((height, column) => {
        const eased = height + (sample.y + lift - height) * ease;
        // Never dive under the ground that is actually drawn.
        heights[row]![column] = Math.max(eased, height - lift * 0.6);
      });
    });
  }
  return {
    street,
    order,
    half,
    spread,
    rowHalfs,
    samples,
    heights,
    deckShift,
    startMesh,
    endMesh,
    markFrom: startMesh,
    markTo: endMesh,
  };
}

/**
 * The stretches of a street that this tile draws. A street that runs on into
 * the next tile is worked out whole, so both tiles agree on it, and each then
 * draws its own part.
 */
function ownParts(strip: Strip, beyond: ReadonlySet<RoadEdge>): Strip[] {
  const { street, samples } = strip;
  if (!street.members.some((edge) => beyond.has(edge))) return [strip];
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
  let from: number | undefined;
  let own = false;
  street.members.forEach((edge, order) => {
    const mine = !beyond.has(edge);
    if (mine && !own) from = order === 0 ? 0 : nearest(street.points[index]!);
    index += edge.points.length - 1;
    const next = street.members[order + 1];
    own = mine;
    if (!mine || (next && !beyond.has(next))) return;
    const to = next ? nearest(street.points[index]!) : samples.length - 1;
    if (from === undefined || to <= from) return;
    const startMesh = samples[from]!.distance;
    const endMesh = samples[to]!.distance;
    parts.push({
      ...strip,
      samples: samples.slice(from, to + 1),
      rowHalfs: strip.rowHalfs.slice(from, to + 1),
      heights: strip.heights.slice(from, to + 1),
      startMesh,
      endMesh,
      markFrom: Math.max(startMesh, strip.markFrom),
      markTo: Math.min(endMesh, strip.markTo),
    });
  });
  return parts;
}

function heightAcross(strip: Strip, row: number, offset: number): number {
  const { spread, rowHalfs } = strip;
  const half = rowHalfs[row]! || 1e-6;
  const heights = strip.heights[row]!;
  const spot =
    ((Math.min(half, Math.max(-half, offset)) + half) / (half * 2)) * (spread.length - 1);
  const low = Math.min(spread.length - 2, Math.floor(spot));
  return heights[low]! + (heights[low + 1]! - heights[low]!) * (spot - low);
}

/** Position on the finished surface, so paint never sinks into the road. */
function onStrip(
  strip: Strip,
  distance: number,
  offset: number,
): { x: number; y: number; z: number } {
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

function addStripSurface(data: GeometryData, strip: Strip): void {
  const { samples, spread, rowHalfs, street } = strip;
  const base = new Color(SURFACE_COLORS[street.class]);
  const lanes = Math.max(1, street.profile.laneCount);
  const rows = samples.map((sample, row) => {
    const color = tint(base, sample.x, sample.z);
    const rowHalf = rowHalfs[row]!;
    return spread.map((fraction, column) => {
      const offset = fraction * rowHalf;
      return makeVertex(
        sample.x + sample.sideX * offset,
        strip.heights[row]![column]!,
        sample.z + sample.sideZ * offset,
        ((fraction + 1) / 2) * lanes,
        rowHalf - Math.abs(offset),
        color,
      );
    });
  });
  for (let row = 1; row < rows.length; row += 1) {
    for (let column = 1; column < spread.length; column += 1) {
      data.addQuad(
        rows[row - 1]![column - 1]!,
        rows[row]![column - 1]!,
        rows[row]![column]!,
        rows[row - 1]![column]!,
      );
    }
  }
}

/** Answers whether a point lies on some other carriageway at the same level. */
class CarriagewayIndex {
  private readonly cells = new Map<
    string,
    { a: Vec3; b: Vec3; half: number; street: Street; rank: number }[]
  >();
  private static readonly size = 24;

  constructor(strips: readonly Strip[]) {
    for (const strip of strips) {
      const { street, half } = strip;
      if (street.family !== "drive") continue;
      const lift = street.elevated ? strip.deckShift : 0;
      for (let index = 1; index < street.points.length; index += 1) {
        const a = street.points[index - 1]!;
        const b = street.points[index]!;
        const entry = {
          a: { x: a.x, y: a.y + lift, z: a.z },
          b: { x: b.x, y: b.y + lift, z: b.z },
          half,
          street,
          rank: RANK[street.class] * 1000 - strip.order,
        };
        const size = CarriagewayIndex.size;
        for (
          let x = Math.floor((Math.min(a.x, b.x) - half) / size);
          x <= Math.floor((Math.max(a.x, b.x) + half) / size);
          x += 1
        ) {
          for (
            let z = Math.floor((Math.min(a.z, b.z) - half) / size);
            z <= Math.floor((Math.max(a.z, b.z) + half) / size);
            z += 1
          ) {
            const key = `${x},${z}`;
            const list = this.cells.get(key);
            if (list) list.push(entry);
            else this.cells.set(key, [entry]);
          }
        }
      }
    }
  }

  covers(
    point: Vec3,
    self: Street | undefined,
    elevated: boolean,
    margin: number,
    aboveRank = -Infinity,
  ): boolean {
    const size = CarriagewayIndex.size;
    const list = this.cells.get(`${Math.floor(point.x / size)},${Math.floor(point.z / size)}`);
    if (!list) return false;
    return list.some(({ a, b, half, street, rank }) => {
      if (street === self || rank <= aboveRank) return false;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.min(
        1,
        Math.max(0, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1)),
      );
      if (Math.hypot(a.x + dx * t - point.x, a.z + dz * t - point.z) > half - margin) return false;
      // Two ground roads always meet; a deck only counts at its own height.
      if (!elevated && !street.elevated) return true;
      return Math.abs(a.y + (b.y - a.y) * t - point.y) < 1.6;
    });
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
  hidden?: (point: Vec3) => boolean,
): void {
  if (end - start < 1e-3 || width <= 0) return;
  const stops = [start];
  for (const { distance } of strip.samples) {
    if (distance > start + 0.05 && distance < end - 0.05) stops.push(distance);
  }
  stops.push(end);
  for (let index = 1; index < stops.length; index += 1) {
    const from = stops[index - 1]!;
    const to = stops[index]!;
    if (hidden?.(onStrip(strip, (from + to) / 2, offset))) continue;
    const corner = (distance: number, side: number) => {
      const point = onStrip(strip, distance, offset + (side * width) / 2);
      return makeVertex(point.x, point.y + lift, point.z, (side + 1) / 2, distance, WHITE);
    };
    data.addQuad(corner(from, -1), corner(to, -1), corner(to, 1), corner(from, 1));
  }
}

function addLaneMarkings(
  data: GeometryData,
  strip: Strip,
  index: CarriagewayIndex,
  options: RoadMeshOptions,
): void {
  const { street, half } = strip;
  const { profile } = street;
  if (!profile.marked) return;
  const lift = options.markingLift ?? 0.016;
  const rank = RANK[street.class] * 1000 - strip.order;
  const crossed = (point: Vec3) => index.covers(point, street, street.elevated, 0.1, rank);
  const merged = (point: Vec3) => index.covers(point, street, street.elevated, 0.3);
  const fast = RANK[street.class] >= RANK.trunk;
  // Edge lines belong to the main roads; in the old streets the kerb does the job.
  if (RANK[street.class] >= RANK.primary && profile.width >= 5) {
    for (const side of [-1, 1]) {
      addRect(
        data,
        strip,
        side * (half - 0.35),
        strip.startMesh,
        strip.endMesh,
        0.14,
        lift,
        merged,
      );
    }
  }
  if (street.class === "service" || profile.width < 5.2) return;
  if (street.sourceWay && options.noLaneMarkings?.has(street.sourceWay)) return;
  const [dash, gap] = fast ? [4, 8] : [3, 4];
  for (const offset of laneBoundaries(profile.width, profile.laneCount)) {
    if (Math.abs(offset) > half - 0.5) continue;
    if (street.oneway === "both" && profile.laneCount >= 4 && Math.abs(offset) < 0.1) {
      for (const side of [-0.13, 0.13])
        addRect(data, strip, side, strip.markFrom, strip.markTo, 0.12, lift, crossed);
      continue;
    }
    for (let at = strip.markFrom + 1; at < strip.markTo - 1; at += dash + gap)
      addRect(data, strip, offset, at, Math.min(strip.markTo, at + dash), 0.12, lift, crossed);
  }
}

/** Vertices across an arm's mouth, ordered by increasing angle round the junction. */
function mouth(arm: JunctionArm, strip: Strip): Vertex[] {
  const start = arm.end === "start";
  const row = start ? 0 : strip.samples.length - 1;
  const sample = strip.samples[row]!;
  const rowHalf = strip.rowHalfs[row]!;
  const across = strip.spread.map((fraction, column) => {
    const offset = fraction * rowHalf;
    return makeVertex(
      sample.x + sample.sideX * offset,
      strip.heights[row]![column]!,
      sample.z + sample.sideZ * offset,
      -1,
      rowHalf - Math.abs(offset),
      WHITE,
    );
  });
  return start ? across : across.reverse();
}

interface KerbPoint extends Vec3 {
  /** Unit direction away from the carriageway. */
  readonly outX: number;
  readonly outZ: number;
}

function addKerbRun(
  data: GeometryData,
  points: readonly KerbPoint[],
  parapet: boolean,
  hidden: (point: Vec3) => boolean,
): void {
  const stone = new Color(parapet ? 0xaaa69c : 0xb4afa4);
  const height = parapet ? PARAPET_HEIGHT : KERB_HEIGHT;
  const width = parapet ? 0.24 : 0.17;
  // Outer face: a deck edge on bridges, otherwise a bedded slope into the paving.
  const [skirt, foot] = parapet ? [width, -0.95] : [width + 0.3, -0.09];
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    if (hidden({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })) continue;
    const at = (p: KerbPoint, out: number, up: number, shade: number) =>
      makeVertex(
        p.x + p.outX * out,
        p.y + up,
        p.z + p.outZ * out,
        0,
        0,
        tint(stone, p.x, p.z).multiplyScalar(shade),
      );
    const quad = (o0: number, y0: number, o1: number, y1: number, s0: number, s1: number) =>
      data.addQuad(at(a, o0, y0, s0), at(b, o0, y0, s0), at(b, o1, y1, s1), at(a, o1, y1, s1), {
        upward: false,
      });
    quad(0, -0.02, 0, height, 0.6, 0.95);
    data.addQuad(
      at(a, 0, height, 1),
      at(b, 0, height, 1),
      at(b, width, height, 1),
      at(a, width, height, 1),
    );
    quad(width, height, skirt, foot, 0.95, parapet ? 0.8 : 0.9);
  }
}

function kerbSide(strip: Strip, side: -1 | 1): KerbPoint[] {
  return strip.samples.map((sample, row) => {
    const length = Math.hypot(sample.sideX, sample.sideZ) || 1;
    const half = strip.rowHalfs[row]!;
    return {
      x: sample.x + sample.sideX * half * side,
      y: heightAcross(strip, row, half * side),
      z: sample.z + sample.sideZ * half * side,
      outX: (sample.sideX / length) * side,
      outZ: (sample.sideZ / length) * side,
    };
  });
}

function addJunction(
  surface: GeometryData,
  kerbs: GeometryData | undefined,
  junction: StreetJunction,
  strips: ReadonlyMap<Street, Strip>,
  terrain: TerrainHeights,
  index: CarriagewayIndex,
  options: RoadMeshOptions,
): void {
  const arms = junction.arms.map((arm) => ({ arm, strip: strips.get(arm.street) }));
  if (arms.some(({ strip }) => !strip)) return;
  const elevated = junction.arms.some(({ street }) => street.elevated);
  const lead = junction.arms.reduce((best, arm) =>
    RANK[arm.street.class] > RANK[best.street.class] ? arm : best,
  );
  const base = new Color(SURFACE_COLORS[lead.street.class]);
  const lift =
    (options.surfaceOffset ?? 0.06) -
    Math.min(...junction.arms.map(({ street }) => crossingDrop(street)));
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
    if (span > 0.3) {
      const steps = corner.control ? Math.min(7, Math.max(2, Math.ceil(span / 1.3))) : 2;
      const middle = corner.control ?? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      for (let step = 1; step < steps; step += 1) {
        const t = step / steps;
        const s = 1 - t;
        const x = s * s * a.x + 2 * s * t * middle.x + t * t * b.x;
        const z = s * s * a.z + 2 * s * t * middle.z + t * t * b.z;
        curve.push(makeVertex(x, ground(x, z, a.y + (b.y - a.y) * t), z, -1, 0, WHITE));
      }
    }
    outline.push(...curve);
    if (!kerbs || span < 0.05) return;
    if (!from.arm.street.profile.hasKerbs || !to.arm.street.profile.hasKerbs) return;
    const line = [a, ...curve, b];
    const run = line.map((point, position) => {
      const before = line[Math.max(0, position - 1)]!;
      const after = line[Math.min(line.length - 1, position + 1)]!;
      const x = after.x - before.x;
      const z = after.z - before.z;
      const length = Math.hypot(x, z) || 1;
      // The outline turns by increasing angle, so outwards is to its right.
      return { x: point.x, y: point.y, z: point.z, outX: z / length, outZ: -x / length };
    });
    addKerbRun(kerbs, run, from.arm.street.bridge && to.arm.street.bridge, (point) =>
      index.covers(point, undefined, elevated, 0.25),
    );
  });
  if (outline.length < 3) return;

  const { x: cx, z: cz } = junction.position;
  const mean = outline.reduce((sum, { y }) => sum + y, 0) / outline.length;
  const reach = Math.max(...outline.map(({ x, z }) => Math.hypot(x - cx, z - cz)));
  const rings = Math.max(1, Math.min(6, Math.ceil(reach / 4)));
  const hub = tint(base, cx, cz);
  const place = (point: Vertex, ring: number): Vertex => {
    const t = ring / rings;
    const x = cx + (point.x - cx) * t;
    const z = cz + (point.z - cz) * t;
    const y = ring === rings ? point.y : ground(x, z, mean + (point.y - mean) * t);
    const color = tint(base, x, z).lerp(hub, 0.5);
    return makeVertex(x, y, z, -1, point.v * t + 3 * (1 - t), color);
  };
  const placed = outline.map((point) =>
    Array.from({ length: rings + 1 }, (_, ring) => place(point, ring)),
  );
  // The ground can rise between two rings. Lift whatever it would come through;
  // the outer edge stays put, because the streets are joined to it.
  const rise = outline.map(() => new Array<number>(rings + 1).fill(0));
  let hubRise = 0;
  // Carried roadworks decks can sit at or below the graded ground, so check
  // every junction; a true bridge deck is far above the terrain and stays put.
  placed.forEach((spoke, order) => {
    const beside = (order + 1) % placed.length;
    for (let ring = 1; ring <= rings; ring += 1) {
      const corners = [spoke[ring - 1]!, spoke[ring]!, placed[beside]![ring - 1]!];
      const far = placed[beside]![ring]!;
      for (const [p, q] of [
        [corners[0]!, far],
        [corners[1]!, far],
        [corners[0]!, corners[1]!],
      ] as const) {
        const level = (p.y + q.y) / 2;
        const short =
          terrain.at((p.x + q.x) / 2, (p.z + q.z) / 2, level - lift) + lift * 0.4 - level;
        if (short <= 0) continue;
        const lifted = Math.min(short * (ring === rings ? 2 : 1), 0.4);
        for (const at of [order, beside])
          for (const row of [ring - 1, ring])
            if (row < rings) rise[at]![row] = Math.max(rise[at]![row]!, lifted);
        if (ring === 1) hubRise = Math.max(hubRise, lifted);
      }
    }
  });
  const at = (order: number, ring: number): Vertex => {
    const vertex = placed[order % placed.length]![ring]!;
    const lifted = ring === 0 ? hubRise : rise[order % placed.length]![ring]!;
    return lifted ? { ...vertex, y: vertex.y + lifted } : vertex;
  };
  const facingUp = (a: Vertex, b: Vertex, c: Vertex) => {
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    // A sliver between two rows of a tight corner would read as a steep plane
    // even though the surface is flat; leave it out.
    if (Math.abs(cross) < 0.1) return;
    if (cross < 0) surface.addTriangle(a, b, c);
    else surface.addTriangle(a, c, b);
  };
  outline.forEach((point, order) => {
    const next = outline[(order + 1) % outline.length]!;
    if (Math.hypot(point.x - next.x, point.z - next.z) < 0.02) return;
    for (let ring = 1; ring <= rings; ring += 1) {
      const outerA = at(order, ring);
      const outerB = at(order + 1, ring);
      const innerA = at(order, ring - 1);
      facingUp(innerA, outerA, outerB);
      if (ring > 1) facingUp(innerA, outerB, at(order + 1, ring - 1));
    }
  });
}

/** True when traffic on this arm drives towards the junction. */
function arrives(arm: JunctionArm): boolean {
  const { oneway } = arm.street;
  return oneway === "both" || (arm.end === "end") === (oneway === "forward");
}

/** Crossings and stop lines. Shortens the lane markings of the arms they use. */
function addJunctionMarkings(
  data: GeometryData,
  junction: StreetJunction,
  roundabout: boolean,
  strips: ReadonlyMap<Street, Strip>,
  options: RoadMeshOptions,
): number {
  const lift = options.markingLift ?? 0.016;
  const real = junction.arms.filter(({ street }) => RANK[street.class] >= RANK.residential);
  let drawn = 0;
  for (const arm of real) {
    const strip = strips.get(arm.street);
    if (!strip) continue;
    const { street, end } = arm;
    const { half } = strip;
    const inwards = end === "start" ? 1 : -1;
    const base = end === "start" ? strip.startMesh : strip.endMesh;
    const room = strip.endMesh - strip.startMesh;
    const band = (from: number, to: number, offset: number, width: number) => {
      const a = base + inwards * from;
      const b = base + inwards * to;
      addRect(data, strip, offset, Math.min(a, b), Math.max(a, b), width, lift);
    };
    // Approaching traffic keeps right: positive offsets when it follows the street.
    const lane = street.oneway === "both" ? half : half * 2;
    const centre = street.oneway === "both" ? (end === "end" ? half / 2 : -half / 2) : 0;
    if (roundabout) {
      if (!arrives(arm) || room < 3) continue;
      for (let at = -lane / 2 + 0.5; at < lane / 2 - 0.2; at += 0.9)
        band(0.3, 0.65, centre + at, 0.5);
      drawn += 1;
      continue;
    }
    if (real.length < 3 || room < 11 || RANK[street.class] >= RANK.trunk) continue;
    if (options.crossings !== false && half >= 1.9) {
      const count = Math.floor((half * 2 - 0.5) / 1);
      for (let stripe = 0; stripe < count; stripe += 1)
        band(0.9, 3.9, stripe - (count - 1) / 2, 0.5);
    }
    if (arrives(arm)) band(4.9, 5.3, centre, lane - 0.5);
    if (end === "start") strip.markFrom = Math.max(strip.markFrom, base + 5.3);
    else strip.markTo = Math.min(strip.markTo, base - 5.3);
    drawn += 1;
  }
  return drawn;
}

/** Carries the main road's lane lines past a side turning. */
function addThroughMarkings(
  data: GeometryData,
  junction: StreetJunction,
  strips: ReadonlyMap<Street, Strip>,
  options: RoadMeshOptions,
): void {
  const { arms } = junction;
  if (arms.length < 3) return;
  for (const [position, a] of arms.entries()) {
    for (const b of arms.slice(position + 1)) {
      if (a.direction.x * b.direction.x + a.direction.z * b.direction.z > -0.9) continue;
      const { profile, class: kind } = a.street;
      if (profile.laneCount !== b.street.profile.laneCount || !profile.marked) continue;
      if (Math.abs(a.half - b.half) > 0.6 || profile.width < 5.2 || kind === "service") continue;
      const others = arms.filter((arm) => arm !== a && arm !== b);
      const limit = RANK[kind] >= RANK.trunk ? Infinity : RANK.living_street;
      if (others.some(({ street }) => RANK[street.class] > limit)) continue;
      const first = strips.get(a.street);
      const second = strips.get(b.street);
      if (!first || !second) continue;
      const lift = (options.markingLift ?? 0.016) + 0.012;
      for (const offset of laneBoundaries(profile.width, profile.laneCount)) {
        const from = onStrip(
          first,
          a.end === "start" ? first.startMesh : first.endMesh,
          a.end === "end" ? offset : -offset,
        );
        const to = onStrip(
          second,
          b.end === "start" ? second.startMesh : second.endMesh,
          b.end === "start" ? offset : -offset,
        );
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const length = Math.hypot(dx, dz);
        if (length < 3) continue;
        const nx = (-dz / length) * 0.06;
        const nz = (dx / length) * 0.06;
        for (let start = 1; start < length - 1; start += 7) {
          const corner = (distance: number, side: number) => {
            const t = Math.min(1, distance / length);
            return makeVertex(
              from.x + dx * t + nx * side,
              from.y + (to.y - from.y) * t + lift,
              from.z + dz * t + nz * side,
              0,
              0,
              WHITE,
            );
          };
          const stop = Math.min(length, start + 3);
          data.addQuad(corner(start, -1), corner(stop, -1), corner(stop, 1), corner(start, 1));
        }
      }
      return;
    }
  }
}

function addPiers(data: GeometryData, strip: Strip, terrain: TerrainHeights): void {
  const { street, half } = strip;
  if (!street.bridge) return;
  const concrete = new Color(0xa29e95);
  // Closes the deck from below so an overpass is not a sheet of paper.
  for (let row = 1; row < strip.samples.length; row += 1) {
    const under = (at: number, side: number) => {
      const sample = strip.samples[at]!;
      const edge = strip.rowHalfs[at]! + 0.24;
      return makeVertex(
        sample.x + sample.sideX * edge * side,
        heightAcross(strip, at, 0) - 0.95,
        sample.z + sample.sideZ * edge * side,
        0,
        0,
        concrete,
      );
    };
    data.addQuad(under(row - 1, -1), under(row - 1, 1), under(row, 1), under(row, -1), {
      upward: false,
    });
  }
  if (strip.endMesh - strip.startMesh < 60) return;
  for (let distance = strip.startMesh + 30; distance < strip.endMesh - 15; distance += 40) {
    for (const lateral of [-half * 0.55, half * 0.55]) {
      const column = onStrip(strip, distance, lateral);
      const top = column.y - 0.4;
      const bottom = terrain.at(column.x, column.z, column.y) - 1;
      if (top - bottom < 0.5) continue;
      const sides = 10;
      const ring = (side: number, y: number) => {
        const angle = (side / sides) * Math.PI * 2;
        return makeVertex(
          column.x + Math.cos(angle) * 0.75,
          y,
          column.z + Math.sin(angle) * 0.75,
          0,
          0,
          tint(concrete, column.x, column.z),
        );
      };
      for (let side = 0; side < sides; side += 1) {
        data.addQuad(
          ring(side, bottom),
          ring(side, top),
          ring(side + 1, top),
          ring(side + 1, bottom),
          { upward: false },
        );
      }
    }
  }
}

function addIsland(
  data: GeometryData,
  kerbs: GeometryData | undefined,
  center: Vec2,
  radius: number,
  fallback: number,
  terrain: TerrainHeights,
  options: RoadMeshOptions,
): void {
  const color = new Color(0x5b7440);
  const segments = 32;
  const rings = Math.max(1, Math.min(8, Math.ceil(radius / 5)));
  const base = options.surfaceOffset ?? 0.06;
  const at = (ring: number, segment: number) => {
    const t = ring / rings;
    const angle = (segment / segments) * Math.PI * 2;
    const x = center.x + Math.cos(angle) * radius * t;
    const z = center.z + Math.sin(angle) * radius * t;
    const mound = Math.min(0.7, radius * 0.05) * (1 - t * t);
    return makeVertex(
      x,
      terrain.at(x, z, fallback) + base + KERB_HEIGHT + mound,
      z,
      0,
      0,
      tint(color, x, z),
    );
  };
  for (let segment = 0; segment < segments; segment += 1) {
    for (let ring = 1; ring <= rings; ring += 1) {
      data.addTriangle(at(ring - 1, segment), at(ring, segment + 1), at(ring, segment));
      if (ring > 1)
        data.addTriangle(at(ring - 1, segment), at(ring - 1, segment + 1), at(ring, segment + 1));
    }
  }
  if (!kerbs) return;
  const run = Array.from({ length: segments + 1 }, (_, segment) => {
    const edge = at(rings, segment);
    const angle = (segment / segments) * Math.PI * 2;
    return {
      x: edge.x + Math.cos(angle) * 0.17,
      y: edge.y - KERB_HEIGHT,
      z: edge.z + Math.sin(angle) * 0.17,
      outX: -Math.cos(angle),
      outZ: -Math.sin(angle),
    };
  });
  addKerbRun(kerbs, run, false, () => false);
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

/** Like `inBounds`, but a point on a shared line belongs to one tile only. */
function holds({ minX, minZ, maxX, maxZ }: BoundsXZ, { x, z }: Vec2): boolean {
  return x >= minX && x < maxX && z >= minZ && z < maxZ;
}

/**
 * Ribbons overhang their tile by up to a sample step. While the neighbour is
 * still streaming, hold this tile's edge height there. The serialized edge
 * elevations come from the surface model and can sit on top of a roof.
 */
function chunkEdgeSampler(bounds: BoundsXZ, sampler: TerrainSampler): TerrainSampler {
  const inset = 1e-3;
  return {
    raycastGround: (origin, direction, maxDistance) =>
      sampler.raycastGround(origin, direction, maxDistance),
    getHeightAt: (x, z) =>
      sampler.getHeightAt(x, z) ??
      sampler.getHeightAt(
        Math.min(bounds.maxX - inset, Math.max(bounds.minX, x)),
        Math.min(bounds.maxZ - inset, Math.max(bounds.minZ, z)),
      ),
  };
}

/**
 * Builds drivable road meshes for one chunk. Ground roads follow the injected
 * terrain sampler; bridge and viaduct decks stay planar across their width and use
 * the elevations serialized on the edge, so a deck never inherits the river bed or
 * the road underneath it.
 */
export function buildRoadMeshes(chunk: WorldChunk, options: RoadMeshOptions): RoadMeshes {
  const started = performance.now();
  const terrain = createTerrainHeights(chunkEdgeSampler(chunk.bounds, options.terrain));
  const surfaceData = new GeometryData();
  const elevatedPositions: number[] = [];
  const markingData = new GeometryData();
  const kerbData = new GeometryData();
  const islandData = new GeometryData();
  let skippedTunnels = 0;
  let minBridgeClearance = Number.POSITIVE_INFINITY;

  const rings = options.graph
    ? findRoundaboutRings(options.graph)
    : inferRoundaboutRings(chunk.roads);
  const ringEdgeIds = new Set(rings.flatMap((ring) => ring.edgeIds));
  const ringNodes = new Set(rings.flatMap((ring) => ring.nodeIds));

  const open: RoadEdge[] = [];
  for (const edge of chunk.roads) {
    if (edge.tunnel && !options.includeTunnels) skippedTunnels += 1;
    else open.push(edge);
  }
  const known = new Set(open.map(({ id }) => id));
  const beyond = new Set((options.beyond ?? []).filter(({ id }) => !known.has(id)));
  const network = buildStreetNetwork(
    beyond.size ? [...open, ...beyond] : open,
    (edge) => roadProfile(edge, options.mappedWidths?.get(sourceWayOf(edge) ?? "")),
    (edge) => String(options.noLaneMarkings?.has(sourceWayOf(edge) ?? "") ?? false),
  );
  const ends = new Map<string, StreetEndShape>();
  for (const { arms } of network.junctions)
    for (const { street, end, trim } of arms) ends.set(`${street.id}|${end}`, { trim });
  network.seams.forEach(({ street, end, tangent, width, taper }: StreetSeam) =>
    ends.set(`${street.id}|${end}`, {
      tangent,
      ...(width === undefined ? {} : { width }),
      ...(taper === undefined ? {} : { taper }),
    }),
  );
  const rampNodes = new Set(
    network.streets.flatMap(({ elevated, startNode, endNode }) =>
      elevated ? [startNode, endNode] : [],
    ),
  );
  for (const { id, elevated, startNode, endNode } of network.streets) {
    if (elevated) continue;
    for (const [end, node] of [
      ["start", startNode],
      ["end", endNode],
    ] as const) {
      if (!rampNodes.has(node)) continue;
      const key = `${id}|${end}`;
      ends.set(key, { ...ends.get(key), level: true });
    }
  }

  const strips = new Map<Street, Strip>();
  for (const street of network.streets) {
    const strip = createStrip(street, strips.size, ends, terrain, options);
    if (strip) strips.set(street, strip);
  }
  const index = new CarriagewayIndex([...strips.values()]);
  const kerbTarget = options.kerbs === false ? undefined : kerbData;
  const checked = (street: Street) =>
    street.elevated &&
    (street.members.every(isRoadworksDeck) ||
      (street.sourceWay !== undefined &&
        options.gradeCheckedElevatedWays?.has(street.sourceWay) === true));

  for (const strip of [...strips.values()].flatMap((strip) => ownParts(strip, beyond))) {
    const { street } = strip;
    const firstCoordinate = surfaceData.positions.length;
    addStripSurface(surfaceData, strip);
    if (checked(street)) {
      for (let at = firstCoordinate; at < surfaceData.positions.length; at += 1)
        elevatedPositions.push(surfaceData.positions[at]!);
    }
    if (street.bridge) {
      for (const sample of strip.samples) {
        const deck = sample.y + strip.deckShift;
        minBridgeClearance = Math.min(
          minBridgeClearance,
          deck - terrain.at(sample.x, sample.z, deck),
        );
      }
      addPiers(kerbData, strip, terrain);
    }
    if (kerbTarget && street.profile.hasKerbs) {
      for (const side of [-1, 1] as const) {
        addKerbRun(kerbTarget, kerbSide(strip, side), street.bridge, (point) =>
          index.covers(point, street, street.elevated, 0.2),
        );
      }
    }
  }

  const bounds = coverageBounds(chunk, 2);
  const markJunctions = options.markings !== false && options.junctionMarkings !== false;
  let marked = 0;
  const aside = new GeometryData();
  for (const junction of network.junctions) {
    // The tile that holds the junction draws it; the other only makes room.
    if (
      junction.arms.some(({ street }) => street.members.some((edge) => beyond.has(edge))) &&
      !holds(chunk.bounds, junction.position)
    ) {
      if (junction.family === "drive" && markJunctions && !ringNodes.has(junction.nodeId))
        addJunctionMarkings(aside, junction, false, strips, options);
      continue;
    }
    const firstCoordinate = surfaceData.positions.length;
    addJunction(surfaceData, kerbTarget, junction, strips, terrain, index, options);
    if (junction.arms.some(({ street }) => checked(street))) {
      for (let at = firstCoordinate; at < surfaceData.positions.length; at += 1)
        elevatedPositions.push(surfaceData.positions[at]!);
    }
    if (junction.family !== "drive" || options.markings === false) continue;
    const roundabout = ringNodes.has(junction.nodeId);
    if (!roundabout) addThroughMarkings(markingData, junction, strips, options);
    if (
      markJunctions &&
      marked < (options.maxJunctionMarkings ?? 160) &&
      inBounds(junction.position, bounds)
    ) {
      const outside = roundabout
        ? {
            ...junction,
            arms: junction.arms.filter(
              ({ street }) => !street.members.some(({ id }) => ringEdgeIds.has(id)),
            ),
          }
        : junction;
      marked += addJunctionMarkings(markingData, outside, roundabout, strips, options);
    }
  }
  if (options.markings !== false) {
    for (const strip of strips.values())
      for (const part of ownParts(strip, beyond))
        addLaneMarkings(markingData, part, index, options);
  }

  if (options.roundaboutIslands !== false) {
    const widths = new Map(open.map((edge) => [edge.id, roadProfile(edge).width]));
    for (const ring of rings) {
      if (!inBounds(ring.center, chunk.bounds)) continue;
      const width = Math.max(0, ...ring.edgeIds.map((id) => widths.get(id) ?? 0));
      const radius = ring.radius - width / 2 - 0.3;
      if (radius < 1.5) continue;
      addIsland(islandData, kerbTarget, ring.center, radius, ring.y, terrain, options);
    }
  }
  const renderedEdges = open.length;
  const bridgeEdges = open.filter(({ bridge }) => bridge).length;
  const roundaboutEdges = open.filter(({ id }) => ringEdgeIds.has(id)).length;

  const group = new Group();
  group.name = `roads:${chunk.id}`;
  surfaceData.smooth();
  const surfaceMaterial = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0,
  });
  surfaceMaterial.name = "road-surface";
  const inlay = options.augustaPaving && chunk.id === "-1,-1";
  // The square is one paved surface; mapped footways across it are only routes.
  const square = options.augustaPaving && SQUARE_TILES.has(chunk.id);
  surfaceMaterial.customProgramCacheKey = () =>
    `road${inlay ? "-augusta" : ""}${square ? "-square" : ""}`;
  surfaceMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, streetUniforms());
    shader.vertexShader =
      "varying vec3 streetPoint;\nvarying vec2 streetLane;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      streetPoint=(modelMatrix*vec4(transformed,1.)).xyz;
      streetLane=uv;`,
      );
    shader.fragmentShader =
      STREET_SURFACES +
      ROAD_WEAR +
      (inlay ? AUGUSTA_INLAY : "") +
      "varying vec3 streetPoint;\nvarying vec2 streetLane;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
      float cobbled=smoothstep(.16,.33,diffuseColor.r);
      diffuseColor.rgb*=mix(roadTone(streetPoint.xz),stoneTone(streetPoint.xz),cobbled);
      diffuseColor.rgb*=mix(roadWear(streetPoint.xz,streetLane),1.,cobbled);
      ${square ? SQUARE_FOOTWAYS : ""}
      ${inlay ? "diffuseColor.rgb*=1.-cobbled*augustaInlay(streetPoint.xz);" : ""}`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
      normal=streetNormal(normal,streetPoint.xz,cobbled,1.-cobbled);`,
        );
  };
  const surface = new Mesh(surfaceData.toGeometry(true), surfaceMaterial);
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
    const material = new MeshStandardMaterial({
      color: 0xf2efe2,
      roughness: 0.7,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    material.name = "road-markings";
    markings = new Mesh(markingData.toGeometry(false), material);
    markings.name = "road-markings";
    group.add(markings);
  }

  let kerbs: Mesh | null = null;
  if (!kerbData.isEmpty()) {
    const material = new MeshStandardMaterial({
      color: 0x9c988f,
      roughness: 0.92,
      metalness: 0,
      side: DoubleSide,
    });
    material.name = "road-kerbs";
    kerbs = new Mesh(kerbData.toGeometry(false), material);
    kerbs.name = "road-kerbs";
    kerbs.receiveShadow = true;
    group.add(kerbs);
  }

  let islands: Mesh | null = null;
  if (!islandData.isEmpty()) {
    const material = new MeshStandardMaterial({ color: 0x43583b, roughness: 1, metalness: 0 });
    material.name = "roundabout-islands";
    islands = new Mesh(islandData.toGeometry(false), material);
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
    renderedEdges,
    bridgeEdges,
    roundaboutEdges,
    skippedTunnels,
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
        const material = child.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
      group.clear();
    },
  };
}
