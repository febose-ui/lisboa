import { isRoadworksDeck } from "../terrain/roadworks";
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
  RoadEdge,
  RoadGraph,
  RoadJunction,
  RoadNode,
  TerrainSampler,
  Vec2,
  WorldChunk,
} from "../../contracts";
import { findBridgeApproachGaps, type BridgeApproachGap } from "./graph";
import { createPath, offsetPoint, sampleCenterline, type Path } from "./polyline";
import {
  laneBoundaries,
  roadProfile,
  SURFACE_COLORS,
  traversesFrom,
  type RoadProfile,
} from "./profile";
import { findRoundaboutRings, type RoundaboutRing } from "./roundabouts";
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

interface EdgeSurface {
  readonly edge: RoadEdge;
  readonly profile: RoadProfile;
  readonly path: Path;
  readonly bridge: boolean;
  readonly deckShift: number;
  /** Finished surface height, including the surface offset. */
  yAt(x: number, z: number, distance: number): number;
  terrainAt(x: number, z: number, fallback: number): number;
}

function makeVertex(x: number, y: number, z: number, u: number, v: number, color: Color): Vertex {
  return { x, y, z, u, v, r: color.r, g: color.g, b: color.b };
}

function tint(base: Color, x: number, z: number): Color {
  const hash = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  const noise = hash - Math.floor(hash);
  return base.clone().multiplyScalar(0.9 + noise * 0.16);
}

function createEdgeSurface(
  edge: RoadEdge,
  profile: RoadProfile,
  terrain: TerrainHeights,
  options: RoadMeshOptions,
): EdgeSurface {
  const path = createPath(edge.points);
  const offset = options.surfaceOffset ?? 0.06;
  const clearance = options.bridgeClearance ?? 0;
  let deckShift = 0;
  if (edge.bridge && !options.useSerializedBridgeProfile) {
    const samples = sampleCenterline(edge.points, Math.max(8, options.sampleStep ?? 6));
    for (const sample of samples) {
      const deckY = path.at(sample.distance).y;
      const groundY = terrain.at(sample.x, sample.z, deckY);
      deckShift = Math.max(deckShift, groundY + clearance - deckY);
    }
  }
  return {
    edge,
    profile,
    path,
    bridge: edge.bridge,
    deckShift,
    terrainAt: (x, z, fallback) => terrain.at(x, z, fallback),
    yAt: (x, z, distance) => {
      if (edge.bridge || edge.id.startsWith("ramp:") || isRoadworksDeck(edge))
        return path.at(distance).y + deckShift + offset;
      return terrain.at(x, z, path.at(distance).y) + offset;
    },
  };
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

// Use the same sampled ground as the lane and its two landings. Split each
// section into a vertical riser and a tread, keeping the high edge above
// the sloping terrain. The existing smooth traversal surface stays intact.
function addStairRibbon(data: GeometryData, surface: EdgeSurface, count: number) {
  const half = surface.profile.width / 2;
  const stone = new Color(0xb7aa96);
  const shade = new Color(0.62, 0.59, 0.54);
  function section(distance: number) {
    const sample = surface.path.at(distance);
    const side = (sign: number) => {
      const p = offsetPoint(sample, sample.normalX, sample.normalZ, half * sign);
      return makeVertex(
        p.x,
        surface.yAt(p.x, p.z, distance),
        p.z,
        (sign + 1) / 2,
        distance / 8,
        tint(stone, sample.x, sample.z),
      );
    };
    return [side(-1), side(1)] as const;
  }
  function wall(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
    data.addQuad(a, b, c, d, { upward: false, color: shade });
  }
  let [a, b] = section(0);
  for (let i = 1; i <= count; i++) {
    const [c, d] = section((surface.path.length * i) / count);
    const l = Math.max(a.y, c.y),
      r = Math.max(b.y, d.y);
    const al = { ...a, y: l },
      br = { ...b, y: r },
      cl = { ...c, y: l },
      dr = { ...d, y: r };
    data.addQuad(al, cl, dr, br);
    wall(a, b, br, al);
    wall(d, c, cl, dr);
    wall(c, a, al, cl);
    wall(b, d, dr, br);
    a = c;
    b = d;
  }
}

function addSurfaceRibbon(
  data: GeometryData,
  surface: EdgeSurface,
  options: RoadMeshOptions,
): void {
  const { profile, edge } = surface;
  const half = profile.width / 2;
  const base = new Color(SURFACE_COLORS[edge.class]);
  const samples = sampleCenterline(edge.points, Math.max(2, options.sampleStep ?? 6));
  if (samples.length < 2) return;

  for (let index = 0; index < samples.length - 1; index += 1) {
    const from = samples[index];
    const to = samples[index + 1];
    if (!from || !to) continue;
    const left = [-half, 0, half] as const;
    const rows = [from, to].map((sample) =>
      left.map((offset) => {
        const point = offsetPoint(sample, sample.normalX, sample.normalZ, offset);
        const y = surface.yAt(point.x, point.z, sample.distance);
        const u = (offset / half + 1) / 2;
        return makeVertex(
          point.x,
          y,
          point.z,
          u,
          sample.distance / 8,
          tint(base, sample.x, sample.z),
        );
      }),
    );
    const [a0, a1, a2] = rows[0] ?? [];
    const [b0, b1, b2] = rows[1] ?? [];
    if (!a0 || !a1 || !a2 || !b0 || !b1 || !b2) continue;
    data.addQuad(a0, b0, b1, a1);
    data.addQuad(a1, b1, b2, a2);
  }
}

function spanSteps(
  from: number,
  to: number,
  maxStep: number,
  visit: (start: number, end: number) => void,
): void {
  let distance = from;
  while (distance < to - 1e-6) {
    const end = Math.min(to, distance + maxStep);
    visit(distance, end);
    distance = end;
  }
}

function addRect(
  data: GeometryData,
  surface: EdgeSurface,
  offset: number,
  start: number,
  end: number,
  width: number,
  lift: number,
): void {
  if (end - start < 1e-3 || width <= 0) return;
  const a = surface.path.at(start);
  const b = surface.path.at(end);
  const leftA = offsetPoint(a, a.normalX, a.normalZ, offset - width / 2);
  const rightA = offsetPoint(a, a.normalX, a.normalZ, offset + width / 2);
  const leftB = offsetPoint(b, b.normalX, b.normalZ, offset - width / 2);
  const rightB = offsetPoint(b, b.normalX, b.normalZ, offset + width / 2);
  const ya = surface.yAt(leftA.x, leftA.z, start) + lift;
  const yb = surface.yAt(rightA.x, rightA.z, start) + lift;
  const yc = surface.yAt(rightB.x, rightB.z, end) + lift;
  const yd = surface.yAt(leftB.x, leftB.z, end) + lift;
  // Slight crown: the middle of a marking sits as close to the surface as possible.
  const white = new Color(1, 1, 1);
  data.addQuad(
    makeVertex(leftA.x, ya, leftA.z, 0, start, white),
    makeVertex(leftB.x, yd, leftB.z, 0, end, white),
    makeVertex(rightB.x, yc, rightB.z, 1, end, white),
    makeVertex(rightA.x, yb, rightA.z, 1, start, white),
  );
}

function addContinuousMarking(
  data: GeometryData,
  surface: EdgeSurface,
  offset: number,
  width: number,
  lift: number,
): void {
  spanSteps(0, surface.path.length, 2.5, (start, end) => {
    addRect(data, surface, offset, start, end, width, lift);
  });
}

function addDashedMarking(
  data: GeometryData,
  surface: EdgeSurface,
  offset: number,
  width: number,
  lift: number,
  dash = 3,
  gap = 4.5,
): void {
  let distance = 0;
  while (distance < surface.path.length) {
    const end = Math.min(surface.path.length, distance + dash);
    addRect(data, surface, offset, distance, end, width, lift);
    distance = end + gap;
  }
}

interface JunctionInfo {
  readonly node: RoadNode;
  readonly kind: RoadJunction["kind"];
  readonly edges: readonly RoadEdge[];
}

function inferJunctions(edges: readonly RoadEdge[]): JunctionInfo[] {
  const incident = new Map<string, RoadEdge[]>();
  const positions = new Map<string, Vec2>();
  for (const edge of edges) {
    const first = edge.points[0];
    const last = edge.points[edge.points.length - 1];
    if (first) positions.set(edge.from, first);
    if (last) positions.set(edge.to, last);
    for (const nodeId of [edge.from, edge.to]) {
      const list = incident.get(nodeId);
      if (list) list.push(edge);
      else incident.set(nodeId, [edge]);
    }
  }
  const junctions: JunctionInfo[] = [];
  for (const [nodeId, list] of incident) {
    if (list.length < 3) continue;
    const position = positions.get(nodeId);
    if (!position) continue;
    junctions.push({
      node: { id: nodeId, position: { x: position.x, y: 0, z: position.z } },
      kind: "intersection",
      edges: list,
    });
  }
  return junctions;
}

function graphJunctions(graph: RoadGraph, edges: readonly RoadEdge[]): JunctionInfo[] {
  const result: JunctionInfo[] = [];
  const incidentByNode = new Map<string, RoadEdge[]>();
  for (const edge of edges) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = incidentByNode.get(nodeId);
      if (list) list.push(edge);
      else incidentByNode.set(nodeId, [edge]);
    }
  }
  for (const junction of graph.junctions.values()) {
    for (const nodeId of junction.nodeIds) {
      const node = graph.nodes.get(nodeId);
      if (!node) continue;
      result.push({
        node,
        kind: junction.kind,
        edges: incidentByNode.get(nodeId) ?? [],
      });
    }
  }
  return result;
}

function addJunctionMarkings(
  data: GeometryData,
  chunk: WorldChunk,
  edges: readonly RoadEdge[],
  surfaces: ReadonlyMap<string, EdgeSurface>,
  ringEdgeIds: ReadonlySet<string>,
  options: RoadMeshOptions,
): void {
  const junctionLimit = options.maxJunctionMarkings ?? 160;
  const bounds = coverageBounds(chunk, 2);
  const junctions = options.graph ? graphJunctions(options.graph, edges) : inferJunctions(edges);
  const lift = options.markingLift ?? 0.025;
  let count = 0;

  for (const junction of junctions) {
    if (count >= junctionLimit) break;
    if (!inBounds(junction.node.position, bounds)) continue;
    if (junction.edges.length === 0) continue;
    const entries = [...junction.edges]
      .filter(
        (edge) =>
          traversesFrom(edge, junction.node.id) &&
          edge.class !== "path" &&
          edge.class !== "pedestrian" &&
          !edge.tunnel &&
          !(junction.kind === "roundabout" && ringEdgeIds.has(edge.id)),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    if (entries.length === 0) continue;

    let zebraDrawn = false;
    for (const edge of entries) {
      const surface = surfaces.get(edge.id);
      if (!surface || surface.path.length < 5) continue;
      const half = surface.profile.width / 2;
      const stopDistance = Math.min(surface.path.length - 1, 4.2);
      if (junction.kind === "roundabout") {
        // Portuguese roundabout entries use a dashed give-way line.
        let offset = -half + 0.4;
        while (offset < half - 0.4) {
          addRect(data, surface, offset + 0.25, stopDistance, stopDistance + 0.3, 0.5, lift);
          offset += 0.9;
        }
      } else {
        addRect(data, surface, 0, stopDistance, stopDistance + 0.35, half * 2 - 0.5, lift);
        const crossable =
          edge.class === "residential" ||
          edge.class === "tertiary" ||
          edge.class === "secondary" ||
          edge.class === "living_street" ||
          edge.class === "unclassified";
        if (
          !zebraDrawn &&
          crossable &&
          options.crossings !== false &&
          surface.path.length > stopDistance + 5.4
        ) {
          zebraDrawn = true;
          const start = stopDistance + 1.2;
          const stripe = 0.5;
          const gap = 0.55;
          for (let offset = -half + 0.45; offset + stripe <= half - 0.35; offset += stripe + gap) {
            addRect(data, surface, offset + stripe / 2, start, start + 2.6, stripe, lift);
          }
        }
      }
      count += 1;
    }
  }
}

function addKerbs(data: GeometryData, surface: EdgeSurface, options: RoadMeshOptions): void {
  if (!surface.profile.hasKerbs) return;
  const half = surface.profile.width / 2;
  const height = surface.bridge ? 0.85 : 0.14;
  const kerbWidth = 0.2;
  const base = new Color(0x9c988f);
  const samples = sampleCenterline(surface.edge.points, Math.max(4, options.sampleStep ?? 6));
  const lift = options.markingLift ?? 0.025;

  for (const side of [-1, 1] as const) {
    const inner = half * side;
    const outer = (half + kerbWidth) * side;
    for (let index = 0; index < samples.length - 1; index += 1) {
      const from = samples[index];
      const to = samples[index + 1];
      if (!from || !to) continue;
      const innerA = offsetPoint(from, from.normalX, from.normalZ, inner);
      const innerB = offsetPoint(to, to.normalX, to.normalZ, inner);
      const outerA = offsetPoint(from, from.normalX, from.normalZ, outer);
      const outerB = offsetPoint(to, to.normalX, to.normalZ, outer);
      const ya = surface.yAt(innerA.x, innerA.z, from.distance) + lift;
      const yb = surface.yAt(innerB.x, innerB.z, to.distance) + lift;
      const top = (x: number, z: number, distance: number, y: number) =>
        makeVertex(x, y + height, z, 0, distance, tint(base, x, z));
      const bottomA = makeVertex(innerA.x, ya, innerA.z, 0, from.distance, base);
      const bottomB = makeVertex(innerB.x, yb, innerB.z, 0, to.distance, base);
      const topA = top(innerA.x, innerA.z, from.distance, ya);
      const topB = top(innerB.x, innerB.z, to.distance, yb);
      const outerTopA = top(outerA.x, outerA.z, from.distance, ya);
      const outerTopB = top(outerB.x, outerB.z, to.distance, yb);
      data.addQuad(bottomA, bottomB, topB, topA, { upward: false });
      data.addQuad(topA, topB, outerTopB, outerTopA, { upward: true });
    }
  }
}

function addPiers(data: GeometryData, surface: EdgeSurface): void {
  if (!surface.bridge) return;
  const span = surface.path.length;
  if (span < 60) return;
  const half = surface.profile.width / 2;
  const concrete = new Color(0x8f8b83);
  for (let distance = 30; distance < span - 15; distance += 40) {
    const point = surface.path.at(distance);
    const top = point.y + surface.deckShift - 0.35;
    for (const lateral of [-half * 0.55, half * 0.55]) {
      const column = offsetPoint(point, point.normalX, point.normalZ, lateral);
      const ground = surface.terrainAt(column.x, column.z, point.y) - 1;
      if (top - ground < 0.5) continue;
      const size = 1.05;
      const corners = [
        { x: column.x - size, z: column.z - size },
        { x: column.x + size, z: column.z - size },
        { x: column.x + size, z: column.z + size },
        { x: column.x - size, z: column.z + size },
      ];
      for (let index = 0; index < 4; index += 1) {
        const a = corners[index];
        const b = corners[(index + 1) % 4];
        if (!a || !b) continue;
        data.addQuad(
          makeVertex(a.x, ground, a.z, 0, 0, concrete),
          makeVertex(b.x, ground, b.z, 1, 0, concrete),
          makeVertex(b.x, top, b.z, 1, 1, tint(concrete, b.x, b.z)),
          makeVertex(a.x, top, a.z, 0, 1, tint(concrete, a.x, a.z)),
          { upward: false },
        );
      }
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

/**
 * Builds drivable road meshes for one chunk. Ground roads follow the injected
 * terrain sampler; bridge and viaduct decks stay planar across their width and use
 * the elevations serialized on the edge, so a deck never inherits the river bed or
 * the road underneath it.
 */
export function buildRoadMeshes(chunk: WorldChunk, options: RoadMeshOptions): RoadMeshes {
  const started = performance.now();
  const materials = options.materials ?? createRoadMaterials();
  const paint: number[] = [];
  const terrain = createTerrainHeights(options.terrain, chunk.bounds);
  const surfaceData = new GeometryData();
  const elevatedPositions: number[] = [];
  const markingData = new GeometryData();
  const kerbData = new GeometryData();
  const islandData = new GeometryData();
  const surfaces = new Map<string, EdgeSurface>();
  let renderedEdges = 0;
  let bridgeEdges = 0;
  let skippedTunnels = 0;
  let minBridgeClearance = Number.POSITIVE_INFINITY;
  let roundaboutEdges = 0;

  const rings = options.graph ? findRoundaboutRings(options.graph) : [];
  const ringEdgeIds = new Set(rings.flatMap((ring) => ring.edgeIds));

  for (const edge of chunk.roads) {
    if (edge.tunnel && !options.includeTunnels) {
      skippedTunnels += 1;
      continue;
    }
    const sourceWay = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
    const profile = roadProfile(edge, sourceWay ? options.mappedWidths?.get(sourceWay) : undefined);
    const surface = createEdgeSurface(edge, profile, terrain, options);
    surfaces.set(edge.id, surface);
    renderedEdges += 1;
    if (edge.bridge) bridgeEdges += 1;
    if (ringEdgeIds.has(edge.id)) roundaboutEdges += 1;
    const firstCoordinate = surfaceData.positions.length;
    const steps = stairCount(edge, surface.path);
    if (steps > 0) addStairRibbon(surfaceData, surface, steps);
    else addSurfaceRibbon(surfaceData, surface, options);
    const marked = options.markings !== false && profile.marked;
    const markedLanes = sourceWay && options.noLaneMarkings?.has(sourceWay) ? 0 : profile.laneCount;
    if (materials.surfacePaint) {
      for (let i = firstCoordinate; i < surfaceData.positions.length; i += 3)
        paint.push(
          marked ? profile.width : 0,
          marked ? markedLanes : 0,
          Number(steps > 0 || profile.surface === "calcada"),
        );
    }
    if (
      isRoadworksDeck(edge) ||
      (!edge.tunnel &&
        sourceWay &&
        options.gradeCheckedElevatedWays?.has(sourceWay) &&
        (edge.bridge || edge.id.startsWith("ramp:")))
    ) {
      elevatedPositions.push(...surfaceData.positions.slice(firstCoordinate));
    }

    if (edge.bridge) {
      const samples = sampleCenterline(edge.points, Math.max(8, options.sampleStep ?? 6));
      for (const sample of samples) {
        const deck = surface.path.at(sample.distance).y + surface.deckShift;
        const ground = terrain.at(sample.x, sample.z, deck);
        minBridgeClearance = Math.min(minBridgeClearance, deck - ground);
      }
    }

    if (marked && !materials.surfacePaint) {
      const lift = options.markingLift ?? 0.025;
      const half = profile.width / 2;
      const edgeLine = 0.12;
      if (profile.width >= 4.5) {
        addContinuousMarking(markingData, surface, -half + 0.35, edgeLine, lift);
        addContinuousMarking(markingData, surface, half - 0.35, edgeLine, lift);
      }
      if (!sourceWay || !options.noLaneMarkings?.has(sourceWay)) {
        for (const offset of laneBoundaries(profile.width, profile.laneCount)) {
          if (Math.abs(offset) > profile.width / 2 - 0.5) continue;
          addDashedMarking(markingData, surface, offset, edgeLine, lift);
        }
      }
    }
    if (options.kerbs !== false) addKerbs(kerbData, surface, options);
    addPiers(kerbData, surface);
  }

  if (options.markings !== false && options.junctionMarkings !== false) {
    addJunctionMarkings(markingData, chunk, chunk.roads, surfaces, ringEdgeIds, options);
  }

  if (options.roundaboutIslands !== false && options.graph) {
    for (const ring of rings) {
      if (!inBounds(ring.center, chunk.bounds)) continue;
      addIslands(islandData, ring, chunk.roads, options);
    }
  }

  const group = new Group();
  group.name = `roads:${chunk.id}`;
  const roadGeometry = surfaceData.toGeometry(true);
  if (materials.surfacePaint)
    roadGeometry.setAttribute("roadPaint", new Float32BufferAttribute(paint, 3));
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
      }
      if (!options.materials) materials.dispose();
      group.clear();
    },
  };
}
