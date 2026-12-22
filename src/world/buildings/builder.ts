import type { ShopPlace } from "./places";
import * as THREE from "three";
import type {
  ChunkId,
  GeoArea,
  PolygonFootprint,
  TerrainSampler,
  Vec2,
  WorldChunk,
  WorldLod,
} from "../../contracts";
import {
  repairFootprint,
  triangulateFootprint,
  validateFootprint,
  type NormalizedFootprint,
} from "./footprint";
import {
  resolveBuildingHeight,
  tintForBuilding,
  type DistrictProfile,
  type GroundRange,
  type ResolvedBuildingHeight,
} from "./height";
import { buildStyledGeometry } from "./styled";
import {
  CHUNK_SEAM_EPSILON,
  footprintTouchesChunkBoundary,
  isBoundaryEdge,
  isCutThrough,
} from "./seams";
import { clipRoofFaces, planHippedRoof, planPitchedRoof, type PitchedRoofPlan } from "./roof";

export { CHUNK_SEAM_EPSILON };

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
   * Opt in to modest pitched roofs. Defaults to false, which keeps the round-1
   * flat massing exactly. Rectangles get gables or hips; courtyard blocks and
   * other irregular plans get a hipped roof that slopes in from every wall.
   * Buildings cut by the tile edge need `whole`, or they keep the flat roof.
   */
  readonly pitchedRoofs?: boolean;
  /**
   * Whole outline of a building the tile edge cut, by area id. Height, paint and
   * roof then come from the whole building, so its parts meet across tiles, and
   * no wall is drawn along the cut.
   */
  readonly whole?: (id: string) => WholeBuilding | undefined;
  /**
   * Optional surveyed paint for a building, usually from `building:colour` and
   * `roof:colour`. Colours are linear RGB. Painted vertices are flagged in the
   * `buildingPaint` attribute (1 = wall, 2 = roof, 3 = both) so styled
   * materials can keep the surveyed colour instead of a procedural palette.
   */
  readonly paint?: BuildingPainter;
  /** Mapped shops of the tile, for styled buildings to put on their walls. */
  readonly places?: readonly ShopPlace[];
}

export interface BuildingPainter {
  (area: GeoArea): BuildingPaint | undefined;
  /**
   * Build Lisbon's own architecture: each building is classified and gets the
   * storeys, facade attributes and roof furniture of its kind.
   */
  readonly styled?: boolean;
}

export interface WholeBuilding {
  readonly footprint: PolygonFootprint;
  readonly ground: GroundRange;
  /** Storeys inferred from neighbours in every tile it touches. */
  readonly storeys?: number;
}

export interface BuildingPaint {
  /** Keep the roof level: sheet-roofed halls and malls. */
  readonly flatRoof?: boolean;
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
  if (options.paint?.styled) return buildStyledGeometry(chunk, options);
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
  let seamEdgesSkipped = 0;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const solids: { area: GeoArea; footprint: NormalizedFootprint; whole: GeoArea }[] = [];
  for (const area of chunk.buildings) {
    const validation = validateFootprint(area.footprint);
    if (validation.ok) {
      solids.push({ area, footprint: validation.footprint, whole: area });
      accepted++;
      continue;
    }
    const before = solids.length;
    for (const footprint of repairFootprint(area.footprint)) {
      const repaired = validateFootprint(footprint);
      if (!repaired.ok) continue;
      solids.push({ area: { ...area, footprint }, footprint: repaired.footprint, whole: area });
    }
    if (solids.length > before) {
      accepted++;
      continue;
    }
    rejected++;
    warnings.push(`${area.id}: ${validation.reason} (${validation.detail})`);
  }

  const roofed = new Set<GeoArea>();
  for (const { area, footprint, whole: source } of solids) {
    const cut = footprintTouchesChunkBoundary(footprint, chunk.bounds)
      ? options.whole?.(area.id)
      : undefined;
    const whole: GeoArea = cut ? { ...source, footprint: cut.footprint } : source;
    // Pieces of one repaired outline share its height, so they still line up.
    const resolved = resolveBuildingHeight(
      { footprint: whole.footprint, tags: area.tags },
      {
        sampler: options.sampler,
        ...(cut ? { ground: cut.ground } : {}),
        district: options.district,
        foundationDepth: options.foundationDepth,
        clampMinHeight: options.clampMinHeight,
        clampMaxHeight: options.clampMaxHeight,
      },
    );
    if (resolved.clamped) heightClamped++;

    const paint = options.paint?.(cut ? whole : area);
    let roofPlan: PitchedRoofPlan | undefined;
    if (
      pitchedRoofs &&
      lod <= 1 &&
      !paint?.flatRoof &&
      (cut || !footprintTouchesChunkBoundary(footprint, chunk.bounds))
    ) {
      const outline = cut ? validateFootprint(cut.footprint) : undefined;
      const normalized = outline ? (outline.ok ? outline.footprint : undefined) : footprint;
      if (normalized)
        roofPlan =
          planPitchedRoof(whole.footprint, normalized, area.tags, resolved) ??
          planHippedRoof(normalized, area.tags, resolved);
      if (cut && roofPlan)
        // One roof over the whole building; draw this tile's part of it once.
        roofPlan = {
          ...roofPlan,
          faces: roofed.has(source) ? [] : clipRoofFaces(roofPlan.faces, chunk.bounds),
        };
      roofed.add(source);
    }

    const wallColor = paint?.wall ?? tintForBuilding(area.id, resolved.district, "wall");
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
      footprint.outer,
      ...(lod === 0 ? footprint.holes : []),
    ];

    for (const ring of rings) {
      for (let index = 0; index < ring.length; index++) {
        const a = ring[index] as Vec2;
        const b = ring[(index + 1) % ring.length] as Vec2;
        if (
          (skipSeamWalls || cut) &&
          isBoundaryEdge(a, b, chunk.bounds) &&
          (!cut || isCutThrough(a, b, cut.footprint))
        ) {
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
      (gableStarts.length > 0 ? vertices : 0),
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
