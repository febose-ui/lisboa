import * as THREE from "three";
import type {
  BoundsXZ,
  ChunkId,
  GeoArea,
  TerrainSampler,
  Vec2,
  WorldChunk,
  WorldLod,
} from "../../contracts";
import {
  footprintCentroid,
  pointInRing,
  ringSelfIntersects,
  splitClippedRing,
  triangulateFootprint,
  validateFootprint,
} from "./footprint";
import {
  classifyDistrict,
  resolveBuildingHeight,
  tintForBuilding,
  type DistrictProfile,
  type ResolvedBuildingHeight,
  type Tint,
} from "./height";
import { planPitchedRoof, type PitchedRoofPlan } from "./roof";
import { distinguishNeighbours, touchesChunkEdge, touchingNeighbours } from "./facade-identity";

export const CHUNK_SEAM_EPSILON = 1e-4;

export interface BuildingsBuildOptions {
  /** Defaults to `chunk.lod`. */
  readonly lod?: WorldLod;
  /** Injected ground sampler. Without one, foundations sit at y = 0. */
  readonly sampler?: TerrainSampler;
  /** Force one district profile instead of classifying every footprint. */
  readonly district?: DistrictProfile;
  readonly foundationDepth?: number;
  readonly clampMinHeight?: number;
  readonly clampMaxHeight?: number;
  /**
   * Skip walls that lie exactly on the chunk boundary. W02 clips features at
   * tile seams, so the neighbouring chunk owns the continuation of that wall
   * and drawing it twice would z-fight. Defaults to true.
   */
  readonly skipSeamWalls?: boolean;
  /**
   * Opt in to modest pitched roofs for footprint/tag combinations the planner
   * supports. Defaults to false, which keeps the round-1 flat massing exactly.
   * Clipped seam footprints, courtyards and unsupported `roof:shape` values
   * always keep the flat roof.
   */
  readonly pitchedRoofs?: boolean;
  readonly parcelRoofs?: boolean;
  /**
   * Optional surveyed paint for a building, usually from `building:colour` and
   * `roof:colour`. Colours are linear RGB. Painted vertices are flagged in the
   * `buildingPaint` attribute (1 = wall, 2 = roof, 3 = both) so styled
   * materials can keep the surveyed colour instead of a procedural palette.
   */
  readonly paint?: (area: GeoArea) => BuildingPaint | undefined;
  /** Optional linear azulejo share and whitewash weight for the facade material. */
  readonly facadeStyle?: (area: GeoArea) => readonly [tiles: number, whitewash: number];
}

export interface BuildingPaint {
  readonly wall?: readonly [number, number, number];
  readonly roof?: readonly [number, number, number];
}

export interface BuildingsMeshStats {
  readonly buildings: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly heightClamped: number;
  readonly wallQuads: number;
  readonly roofTriangles: number;
  readonly pitchedRoofs: number;
  readonly roofGableTriangles: number;
  readonly seamEdgesSkipped: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly estimatedBytes: number;
  readonly minY: number;
  readonly maxY: number;
  readonly buildMs: number;
}

export interface ChunkBuildingsStats extends BuildingsMeshStats {
  readonly chunkId: ChunkId;
  readonly lod: WorldLod;
}

export interface ChunkBuildingGeometry {
  readonly geometry: THREE.BufferGeometry;
  readonly stats: ChunkBuildingsStats;
  readonly warnings: readonly string[];
}

export interface BuiltChunkBuildings extends ChunkBuildingGeometry {
  readonly mesh: THREE.Mesh;
}

export interface BuildingsGroupResult {
  readonly group: THREE.Group;
  readonly built: readonly BuiltChunkBuildings[];
  readonly totals: BuildingsMeshStats;
}

function isBoundaryEdge(a: Vec2, b: Vec2, bounds: BoundsXZ): boolean {
  const onMinX =
    Math.abs(a.x - bounds.minX) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.x - bounds.minX) <= CHUNK_SEAM_EPSILON;
  const onMaxX =
    Math.abs(a.x - bounds.maxX) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.x - bounds.maxX) <= CHUNK_SEAM_EPSILON;
  const onMinZ =
    Math.abs(a.z - bounds.minZ) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.z - bounds.minZ) <= CHUNK_SEAM_EPSILON;
  const onMaxZ =
    Math.abs(a.z - bounds.maxZ) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.z - bounds.maxZ) <= CHUNK_SEAM_EPSILON;
  return onMinX || onMaxX || onMinZ || onMaxZ;
}

/**
 * A footprint touching a tile edge was clipped by W02. Its pitched roof would be
 * half a roof on each tile, so these buildings keep the flat cap.
 */
function footprintTouchesChunkBoundary(
  footprint: { readonly outer: readonly Vec2[]; readonly holes: readonly (readonly Vec2[])[] },
  bounds: BoundsXZ,
): boolean {
  for (const ring of [footprint.outer, ...footprint.holes]) {
    for (const point of ring) {
      if (
        Math.abs(point.x - bounds.minX) <= CHUNK_SEAM_EPSILON ||
        Math.abs(point.x - bounds.maxX) <= CHUNK_SEAM_EPSILON ||
        Math.abs(point.z - bounds.minZ) <= CHUNK_SEAM_EPSILON ||
        Math.abs(point.z - bounds.maxZ) <= CHUNK_SEAM_EPSILON
      ) {
        return true;
      }
    }
  }
  return false;
}

function addVertex(
  positions: number[],
  normals: number[],
  colors: number[],
  x: number,
  y: number,
  z: number,
  normalX: number,
  normalY: number,
  normalZ: number,
  color: readonly [number, number, number],
): number {
  const index = positions.length / 3;
  positions.push(x, y, z);
  normals.push(normalX, normalY, normalZ);
  colors.push(color[0], color[1], color[2]);
  return index;
}

interface WallContext {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly indices: number[];
  readonly baseY: number;
  readonly topY: number;
  readonly wallColor: readonly [number, number, number];
}

function addWallQuad(context: WallContext, a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length <= CHUNK_SEAM_EPSILON) return false;
  const normalX = dz / length;
  const normalZ = -dx / length;
  const bottomA = addVertex(
    context.positions,
    context.normals,
    context.colors,
    a.x,
    context.baseY,
    a.z,
    normalX,
    0,
    normalZ,
    context.wallColor,
  );
  const topA = addVertex(
    context.positions,
    context.normals,
    context.colors,
    a.x,
    context.topY,
    a.z,
    normalX,
    0,
    normalZ,
    context.wallColor,
  );
  const topB = addVertex(
    context.positions,
    context.normals,
    context.colors,
    b.x,
    context.topY,
    b.z,
    normalX,
    0,
    normalZ,
    context.wallColor,
  );
  const bottomB = addVertex(
    context.positions,
    context.normals,
    context.colors,
    b.x,
    context.baseY,
    b.z,
    normalX,
    0,
    normalZ,
    context.wallColor,
  );
  // Outward normal for a ring wound to positive (x, z) area.
  context.indices.push(bottomA, topA, topB, bottomA, topB, bottomB);
  return true;
}

function addRoof(
  positions: number[],
  normals: number[],
  colors: number[],
  indices: number[],
  area: GeoArea,
  resolved: ResolvedBuildingHeight,
  roofColor: readonly [number, number, number],
  includeHoles: boolean,
): number {
  const triangles = triangulateFootprint(
    area.footprint.outer,
    includeHoles ? area.footprint.holes : [],
  );
  for (const triangle of triangles) {
    const a = addVertex(
      positions,
      normals,
      colors,
      triangle.a.x,
      resolved.topY,
      triangle.a.z,
      0,
      1,
      0,
      roofColor,
    );
    const b = addVertex(
      positions,
      normals,
      colors,
      triangle.b.x,
      resolved.topY,
      triangle.b.z,
      0,
      1,
      0,
      roofColor,
    );
    const c = addVertex(
      positions,
      normals,
      colors,
      triangle.c.x,
      resolved.topY,
      triangle.c.z,
      0,
      1,
      0,
      roofColor,
    );
    indices.push(a, b, c);
  }
  return triangles.length;
}

/**
 * Append a planned pitched roof. Roof faces use the roof tint and vertical gable
 * fills use the wall tint, so the shared one-material massing shader keeps
 * working without a second draw call.
 */
function addPitchedRoof(
  positions: number[],
  normals: number[],
  colors: number[],
  indices: number[],
  plan: PitchedRoofPlan,
  roofColor: readonly [number, number, number],
  wallColor: readonly [number, number, number],
): { roofTriangles: number; gableStarts: number[] } {
  let roofTriangles = 0;
  const gableStarts: number[] = [];
  for (const face of plan.faces) {
    const abx = face.b.x - face.a.x;
    const aby = face.b.y - face.a.y;
    const abz = face.b.z - face.a.z;
    const acx = face.c.x - face.a.x;
    const acy = face.c.y - face.a.y;
    const acz = face.c.z - face.a.z;
    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const length = Math.hypot(nx, ny, nz);
    if (length <= 1e-9) continue;
    nx /= length;
    ny /= length;
    nz /= length;
    const color = face.kind === "roof" ? roofColor : wallColor;
    const a = addVertex(
      positions,
      normals,
      colors,
      face.a.x,
      face.a.y,
      face.a.z,
      nx,
      ny,
      nz,
      color,
    );
    const b = addVertex(
      positions,
      normals,
      colors,
      face.b.x,
      face.b.y,
      face.b.z,
      nx,
      ny,
      nz,
      color,
    );
    const c = addVertex(
      positions,
      normals,
      colors,
      face.c.x,
      face.c.y,
      face.c.z,
      nx,
      ny,
      nz,
      color,
    );
    indices.push(a, b, c);
    if (face.kind === "roof") roofTriangles++;
    else gableStarts.push(a);
  }
  return { roofTriangles, gableStarts };
}

/**
 * Replaces footprints that tile clipping left self-overlapping with the simple
 * rings they are made of, so the building is still extruded (see
 * `splitClippedRing`). Courtyards go to the piece that contains them.
 */
export function repairClippedBuildings(
  buildings: readonly GeoArea[],
  bounds: BoundsXZ,
): readonly GeoArea[] {
  let result: GeoArea[] | undefined;
  buildings.forEach((area, index) => {
    const validation = validateFootprint(area.footprint);
    if (!validation.ok && validation.reason === "hole-outside") {
      // Clipping a multipolygon at the tile edge keeps all its courtyards,
      // including ones that now lie across or beyond the cut. Drop those
      // (they belong to the neighbouring piece); any other stray hole still
      // rejects the building.
      const outer = area.footprint.outer;
      const beyondCut = (hole: readonly Vec2[]) =>
        hole.some(
          (p) =>
            p.x <= bounds.minX + CHUNK_SEAM_EPSILON ||
            p.x >= bounds.maxX - CHUNK_SEAM_EPSILON ||
            p.z <= bounds.minZ + CHUNK_SEAM_EPSILON ||
            p.z >= bounds.maxZ - CHUNK_SEAM_EPSILON,
        );
      const holes = area.footprint.holes.filter((hole) => !beyondCut(hole));
      const kept = { ...area, footprint: { outer, holes } };
      result ??= buildings.slice(0, index);
      result.push(validateFootprint(kept.footprint).ok ? kept : area);
      return;
    }
    if (validation.ok || validation.reason !== "self-intersecting") {
      result?.push(area);
      return;
    }
    const pieces = splitClippedRing(area.footprint.outer, bounds);
    if (pieces.length === 0 || pieces.some(ringSelfIntersects)) {
      result?.push(area);
      return;
    }
    result ??= buildings.slice(0, index);
    for (const outer of pieces) {
      const holes = area.footprint.holes.filter(
        (hole) => hole.length > 0 && pointInRing(hole[0]!, outer),
      );
      result.push({ ...area, footprint: { outer, holes } });
    }
  });
  return result ?? buildings;
}

/**
 * Wall tints for a chunk's buildings, nudged so no two touching buildings
 * share a facade palette and bay pattern (R8.1, see facade-identity.ts).
 */
export function chunkFacadeWalls(
  areas: readonly GeoArea[],
  paints: readonly (BuildingPaint | undefined)[],
  bounds: BoundsXZ,
  district?: DistrictProfile,
): Tint[] {
  return distinguishNeighbours(
    areas.map((area, index) => {
      const painted = !!paints[index]?.wall;
      return {
        wall:
          paints[index]?.wall ??
          tintForBuilding(
            area.id,
            district ?? classifyDistrict(footprintCentroid(area.footprint)),
            "wall",
          ),
        painted,
        fixed: painted || touchesChunkEdge(area.footprint.outer, bounds, CHUNK_SEAM_EPSILON),
      };
    }),
    touchingNeighbours(areas),
  );
}

/**
 * Grey massing for one 250 m chunk: extruded outer walls, courtyard walls and a
 * flat roof, optionally replaced by supported pitched roofs. The mesh is
 * world-space, so its parent can stay at the origin.
 *
 * LOD 0 keeps courtyard walls and roof openings. LOD 1 drops courtyard walls.
 * LOD 2 also fills courtyards with a solid roof. Outer walls are identical at
 * every level so tiles still meet at shared seams.
 */
export function buildChunkBuildingGeometry(
  chunk: WorldChunk,
  options: BuildingsBuildOptions = {},
): ChunkBuildingGeometry {
  const started = performance.now();
  const lod: WorldLod = options.lod ?? chunk.lod;
  const skipSeamWalls = options.skipSeamWalls ?? true;
  const pitchedRoofs = options.pitchedRoofs ?? false;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const warnings: string[] = [];

  let accepted = 0;
  let rejected = 0;
  let heightClamped = 0;
  let wallQuads = 0;
  let roofTriangles = 0;
  let pitchedRoofCount = 0;
  const gableStarts: number[] = [];
  const paintRanges: [number, number, number][] = [];
  const bareRanges: [number, number][] = [];
  const styleRanges: [number, number, number, number][] = [];
  let seamEdgesSkipped = 0;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const areas = repairClippedBuildings(chunk.buildings, chunk.bounds);
  const paints = areas.map((area) => options.paint?.(area));
  const walls = chunkFacadeWalls(areas, paints, chunk.bounds, options.district);

  for (let areaIndex = 0; areaIndex < areas.length; areaIndex++) {
    const area = areas[areaIndex]!;
    const validation = validateFootprint(area.footprint);
    if (!validation.ok) {
      rejected++;
      warnings.push(`${area.id}: ${validation.reason} (${validation.detail})`);
      continue;
    }

    const resolved = resolveBuildingHeight(
      { footprint: area.footprint, tags: area.tags },
      {
        sampler: options.sampler,
        district: options.district,
        foundationDepth: options.foundationDepth,
        clampMinHeight: options.clampMinHeight,
        clampMaxHeight: options.clampMaxHeight,
      },
    );
    if (resolved.clamped) heightClamped++;

    let roofPlan: PitchedRoofPlan | undefined;
    if (
      pitchedRoofs &&
      lod <= 1 &&
      !footprintTouchesChunkBoundary(validation.footprint, chunk.bounds)
    ) {
      roofPlan = planPitchedRoof(
        area.footprint,
        validation.footprint,
        area.tags,
        resolved,
        options.parcelRoofs,
      );
    }

    const paint = paints[areaIndex];
    const wallColor = walls[areaIndex]!;
    const roofColor = paint?.roof ?? tintForBuilding(area.id, resolved.district, "roof");
    const paintFlag = (paint?.wall ? 1 : 0) + (paint?.roof ? 2 : 0);
    const firstVertex = positions.length / 3;
    const context: WallContext = {
      positions,
      normals,
      colors,
      indices,
      baseY: resolved.baseY,
      topY: roofPlan ? roofPlan.eaveY : resolved.topY,
      wallColor,
    };

    const rings: readonly (readonly Vec2[])[] = [
      validation.footprint.outer,
      ...(lod === 0 ? validation.footprint.holes : []),
    ];

    for (const ring of rings) {
      for (let index = 0; index < ring.length; index++) {
        const a = ring[index] as Vec2;
        const b = ring[(index + 1) % ring.length] as Vec2;
        if (skipSeamWalls && isBoundaryEdge(a, b, chunk.bounds)) {
          seamEdgesSkipped++;
          continue;
        }
        if (addWallQuad(context, a, b)) wallQuads++;
      }
    }

    if (roofPlan) {
      const added = addPitchedRoof(
        positions,
        normals,
        colors,
        indices,
        roofPlan,
        roofColor,
        wallColor,
      );
      roofTriangles += added.roofTriangles;
      gableStarts.push(...added.gableStarts);
      pitchedRoofCount++;
    } else {
      roofTriangles += addRoof(
        positions,
        normals,
        colors,
        indices,
        area,
        resolved,
        roofColor,
        lod <= 1,
      );
    }

    if (paintFlag) paintRanges.push([firstVertex, positions.length / 3, paintFlag]);
    if (area.tags.amenity === "ferry_terminal")
      bareRanges.push([firstVertex, positions.length / 3]);
    if (options.facadeStyle) {
      const [tiles, whitewash] = options.facadeStyle(area);
      styleRanges.push([
        firstVertex,
        positions.length / 3,
        Math.round(tiles * 255),
        Math.round(whitewash * 255),
      ]);
    }
    accepted++;
    if (resolved.baseY < minY) minY = resolved.baseY;
    if (resolved.topY > maxY) maxY = resolved.topY;
  }

  const vertices = positions.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(normals), 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(Float32Array.from(colors), 3));
  if (gableStarts.length > 0) {
    const gables = new Uint8Array(vertices);
    for (const start of gableStarts) gables.fill(1, start, start + 3);
    geometry.setAttribute("buildingGable", new THREE.BufferAttribute(gables, 1));
  }
  if (paintRanges.length > 0) {
    const painted = new Uint8Array(vertices);
    for (const [start, end, flag] of paintRanges) painted.fill(flag, start, end);
    geometry.setAttribute("buildingPaint", new THREE.BufferAttribute(painted, 1));
  }
  if (bareRanges.length > 0) {
    const bare = new Uint8Array(vertices);
    for (const [start, end] of bareRanges) bare.fill(1, start, end);
    geometry.setAttribute("buildingBare", new THREE.BufferAttribute(bare, 1));
  }
  if (styleRanges.length > 0) {
    const styles = new Uint8Array(vertices * 2);
    for (const [start, end, tiles, whitewash] of styleRanges) {
      for (let vertex = start; vertex < end; vertex++) {
        styles[vertex * 2] = tiles;
        styles[vertex * 2 + 1] = whitewash;
      }
    }
    geometry.setAttribute("lisbonDistrictStyle", new THREE.BufferAttribute(styles, 2, true));
  }
  const indexArray = vertices > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices);
  geometry.setIndex(new THREE.BufferAttribute(indexArray, 1));
  geometry.setDrawRange(0, indices.length);
  if (vertices > 0) {
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  } else {
    geometry.boundingBox = new THREE.Box3();
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  }

  const bytesPerIndex = vertices > 65535 ? 4 : 2;
  const stats: ChunkBuildingsStats = {
    chunkId: chunk.id,
    lod,
    buildings: chunk.buildings.length,
    accepted,
    rejected,
    heightClamped,
    wallQuads,
    roofTriangles,
    pitchedRoofs: pitchedRoofCount,
    roofGableTriangles: gableStarts.length,
    seamEdgesSkipped,
    vertices,
    triangles: indices.length / 3,
    drawCalls: indices.length > 0 ? 1 : 0,
    estimatedBytes:
      (positions.length + normals.length + colors.length) * 4 +
      indices.length * bytesPerIndex +
      (gableStarts.length > 0 ? vertices : 0) +
      (styleRanges.length > 0 ? vertices * 2 : 0),
    minY: Number.isFinite(minY) ? minY : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
    buildMs: performance.now() - started,
  };
  geometry.userData.buildings = stats;

  return { geometry, stats, warnings };
}

/** Build one chunk and wrap it in a shadow-casting mesh. */
export function buildChunkBuildings(
  chunk: WorldChunk,
  material: THREE.Material,
  options: BuildingsBuildOptions = {},
): BuiltChunkBuildings {
  const built = buildChunkBuildingGeometry(chunk, options);
  const mesh = new THREE.Mesh(built.geometry, material);
  mesh.name = `buildings:${chunk.id}:lod${built.stats.lod}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.visible = built.stats.triangles > 0;
  mesh.updateMatrix();
  mesh.userData.buildings = built.stats;
  return { ...built, mesh };
}

function sumStats(built: readonly ChunkBuildingGeometry[]): BuildingsMeshStats {
  let buildings = 0;
  let accepted = 0;
  let rejected = 0;
  let heightClamped = 0;
  let wallQuads = 0;
  let roofTriangles = 0;
  let pitchedRoofs = 0;
  let roofGableTriangles = 0;
  let seamEdgesSkipped = 0;
  let vertices = 0;
  let triangles = 0;
  let drawCalls = 0;
  let estimatedBytes = 0;
  let buildMs = 0;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const chunk of built) {
    const stats = chunk.stats;
    buildings += stats.buildings;
    accepted += stats.accepted;
    rejected += stats.rejected;
    heightClamped += stats.heightClamped;
    wallQuads += stats.wallQuads;
    roofTriangles += stats.roofTriangles;
    pitchedRoofs += stats.pitchedRoofs;
    roofGableTriangles += stats.roofGableTriangles;
    seamEdgesSkipped += stats.seamEdgesSkipped;
    vertices += stats.vertices;
    triangles += stats.triangles;
    drawCalls += stats.drawCalls;
    estimatedBytes += stats.estimatedBytes;
    buildMs += stats.buildMs;
    if (stats.triangles > 0) {
      minY = Math.min(minY, stats.minY);
      maxY = Math.max(maxY, stats.maxY);
    }
  }

  return {
    buildings,
    accepted,
    rejected,
    heightClamped,
    wallQuads,
    roofTriangles,
    pitchedRoofs,
    roofGableTriangles,
    seamEdgesSkipped,
    vertices,
    triangles,
    drawCalls,
    estimatedBytes,
    minY: Number.isFinite(minY) ? minY : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
    buildMs,
  };
}

/**
 * Build every chunk into one group. Each chunk is a single draw call; the group
 * is the unit callers add to and remove from their scene.
 */
export function buildBuildingsGroup(
  chunks: readonly WorldChunk[],
  material: THREE.Material,
  options: BuildingsBuildOptions = {},
): BuildingsGroupResult {
  const group = new THREE.Group();
  group.name = "buildings";
  const started = performance.now();
  const built: BuiltChunkBuildings[] = [];
  for (const chunk of chunks) {
    const entry = buildChunkBuildings(chunk, material, options);
    group.add(entry.mesh);
    built.push(entry);
  }
  return {
    group,
    built,
    totals: { ...sumStats(built), buildMs: performance.now() - started },
  };
}

export function disposeBuildingGeometry(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
}

/** Dispose geometry for every mesh in a group. Materials stay caller-owned. */
export function disposeBuildingsGroup(group: THREE.Group): void {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  group.clear();
}
