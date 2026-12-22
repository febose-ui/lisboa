import * as THREE from "three";
import type { HeightGrid, Vec3, WorldChunk, WorldLod } from "../../contracts";
import { preparedHeightGrid, sampleHeight, type PreparedHeightGrid } from "./height-grid";
import {
  createSplatContext,
  packSplatWeights,
  splatWeightsAt,
  type SplatSurroundings,
} from "./splat";

export interface TerrainNeighbourGrids {
  readonly west?: HeightGrid;
  readonly east?: HeightGrid;
  readonly north?: HeightGrid;
  readonly south?: HeightGrid;
}

export interface TerrainGeometryOptions {
  /** Defaults to `chunk.lod`. */
  readonly lod?: WorldLod;
  /** Vertical edge skirt in metres, used to hide cracks between mixed LODs. */
  readonly skirt?: number;
  /** Emit the five-way material splat attribute. Defaults to true. */
  readonly splat?: boolean;
  /**
   * Road meshes draw the carriageway. Paint calçada beneath them so the 5 m
   * splat lattice does not bleed asphalt onto pavements. Defaults to false.
   */
  readonly meshedRoads?: boolean;
  /** Buildings and streets just outside the chunk, for a splat without seams. */
  readonly beyond?: SplatSurroundings;
  /**
   * Adjacent height grids. When supplied, boundary normals are computed with a
   * cross-tile central difference, so lighting is continuous across seams and
   * independent of LOD. Heights always remain the tile's own samples.
   */
  readonly neighbours?: TerrainNeighbourGrids;
}

export interface TerrainGeometryResult {
  readonly geometry: THREE.BufferGeometry;
  readonly lod: WorldLod;
  readonly vertices: number;
  readonly triangles: number;
  readonly filledSamples: number;
  readonly prepared: PreparedHeightGrid;
}

/** Number of source samples skipped per LOD level. */
export function lodStep(lod: WorldLod): number {
  return lod === 0 ? 1 : lod === 1 ? 2 : 4;
}

/**
 * Sample indices used by a LOD. Includes the last sample so every LOD reaches
 * the tile edge, and coarser levels remain a subset of finer levels whenever
 * the step divides the grid. That keeps seam heights identical across LODs.
 */
export function lodSampleIndices(count: number, lod: WorldLod): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const step = lodStep(lod);
  const indices: number[] = [];
  for (let index = 0; index < count; index += step) indices.push(index);
  if ((indices[indices.length - 1] as number) !== count - 1) indices.push(count - 1);
  return indices;
}

interface NeighbourSamplers {
  readonly west?: PreparedHeightGrid;
  readonly east?: PreparedHeightGrid;
  readonly north?: PreparedHeightGrid;
  readonly south?: PreparedHeightGrid;
}

function prepareNeighbours(
  neighbours: TerrainNeighbourGrids | undefined,
): NeighbourSamplers | undefined {
  if (!neighbours) return undefined;
  return {
    west: neighbours.west ? preparedHeightGrid(neighbours.west) : undefined,
    east: neighbours.east ? preparedHeightGrid(neighbours.east) : undefined,
    north: neighbours.north ? preparedHeightGrid(neighbours.north) : undefined,
    south: neighbours.south ? preparedHeightGrid(neighbours.south) : undefined,
  };
}

function vertexNormal(
  grid: PreparedHeightGrid,
  column: number,
  row: number,
  neighbours: NeighbourSamplers,
): Vec3 {
  const index = row * grid.columns + column;
  const height = grid.heights[index] as number;
  const x = grid.bounds.minX + column * grid.spacingX;
  const z = grid.bounds.minZ + row * grid.spacingZ;

  let west: number | undefined;
  let east: number | undefined;
  let north: number | undefined;
  let south: number | undefined;

  if (column > 0) west = grid.heights[index - 1] as number;
  else if (neighbours.west) west = sampleHeight(neighbours.west, x - grid.spacingX, z);
  if (column + 1 < grid.columns) east = grid.heights[index + 1] as number;
  else if (neighbours.east) east = sampleHeight(neighbours.east, x + grid.spacingX, z);

  if (row > 0) north = grid.heights[index - grid.columns] as number;
  else if (neighbours.north) north = sampleHeight(neighbours.north, x, z - grid.spacingZ);
  if (row + 1 < grid.rows) south = grid.heights[index + grid.columns] as number;
  else if (neighbours.south) south = sampleHeight(neighbours.south, x, z + grid.spacingZ);

  let slopeX = 0;
  if (west !== undefined && east !== undefined) {
    slopeX = (east - west) / (2 * grid.spacingX);
  } else if (west !== undefined) {
    slopeX = (height - west) / grid.spacingX;
  } else if (east !== undefined) {
    slopeX = (east - height) / grid.spacingX;
  }

  let slopeZ = 0;
  if (north !== undefined && south !== undefined) {
    slopeZ = (south - north) / (2 * grid.spacingZ);
  } else if (north !== undefined) {
    slopeZ = (height - north) / grid.spacingZ;
  } else if (south !== undefined) {
    slopeZ = (south - height) / grid.spacingZ;
  }

  const length = Math.hypot(slopeX, 1, slopeZ);
  return { x: -slopeX / length, y: 1 / length, z: -slopeZ / length };
}

function pushVertex(
  positions: number[],
  normals: number[],
  splat: number[],
  position: Vec3,
  normal: Vec3,
  weights: readonly [number, number, number, number],
): number {
  const index = positions.length / 3;
  positions.push(position.x, position.y, position.z);
  normals.push(normal.x, normal.y, normal.z);
  splat.push(weights[0], weights[1], weights[2], weights[3]);
  return index;
}

/**
 * Build a renderable terrain surface for one chunk. Positions are world-space,
 * so the mesh itself sits at the origin. The cell triangulation (north-west to
 * south-east diagonal) is identical to `sampleHeight` in `height-grid.ts`.
 */
export function buildTerrainGeometry(
  chunk: WorldChunk,
  options: TerrainGeometryOptions = {},
): TerrainGeometryResult {
  const lod: WorldLod = options.lod ?? chunk.lod;
  const skirt = Math.max(0, options.skirt ?? 0);
  const grid = preparedHeightGrid(chunk.terrain.heightmap);
  const columns = lodSampleIndices(grid.columns, lod);
  const rows = lodSampleIndices(grid.rows, lod);
  const context =
    options.splat === false
      ? undefined
      : createSplatContext(chunk, {
          meshedRoads: options.meshedRoads ?? false,
          ...(options.beyond ? { beyond: options.beyond } : {}),
        });
  const neighbours = prepareNeighbours(options.neighbours);

  const positions: number[] = [];
  const normals: number[] = [];
  const splat: number[] = [];
  const indices: number[] = [];
  const vertexIndex = new Map<string, number>();

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex] as number;
    for (let columnIndex = 0; columnIndex < columns.length; columnIndex++) {
      const column = columns[columnIndex] as number;
      const sample = row * grid.columns + column;
      const position: Vec3 = {
        x: grid.bounds.minX + column * grid.spacingX,
        y: grid.heights[sample] as number,
        z: grid.bounds.minZ + row * grid.spacingZ,
      };
      const normal: Vec3 = neighbours
        ? vertexNormal(grid, column, row, neighbours)
        : {
            x: grid.normals[sample * 3] as number,
            y: grid.normals[sample * 3 + 1] as number,
            z: grid.normals[sample * 3 + 2] as number,
          };
      const weights = context
        ? packSplatWeights(splatWeightsAt(context, position.x, position.z, normal))
        : ([0, 0, 0, 0] as const);
      const index = pushVertex(positions, normals, splat, position, normal, weights);
      vertexIndex.set(`${columnIndex},${rowIndex}`, index);
    }
  }

  for (let rowIndex = 0; rowIndex + 1 < rows.length; rowIndex++) {
    for (let columnIndex = 0; columnIndex + 1 < columns.length; columnIndex++) {
      const a = vertexIndex.get(`${columnIndex},${rowIndex}`) as number;
      const b = vertexIndex.get(`${columnIndex + 1},${rowIndex}`) as number;
      const c = vertexIndex.get(`${columnIndex},${rowIndex + 1}`) as number;
      const d = vertexIndex.get(`${columnIndex + 1},${rowIndex + 1}`) as number;
      // Two triangles split by the north-west to south-east diagonal. Winding
      // is counter-clockwise seen from above (+Y).
      indices.push(a, d, b, a, c, d);
    }
  }

  if (skirt > 0 && columns.length > 1 && rows.length > 1) {
    const addSkirtEdge = (sequence: readonly [number, number][], normal: Vec3) => {
      const tops: number[] = [];
      const bottoms: number[] = [];
      for (const [columnIndex, rowIndex] of sequence) {
        const top = vertexIndex.get(`${columnIndex},${rowIndex}`) as number;
        const x = positions[top * 3] as number;
        const y = positions[top * 3 + 1] as number;
        const z = positions[top * 3 + 2] as number;
        const bottom = pushVertex(positions, normals, splat, { x, y: y - skirt, z }, normal, [
          splat[top * 4] as number,
          splat[top * 4 + 1] as number,
          splat[top * 4 + 2] as number,
          splat[top * 4 + 3] as number,
        ]);
        tops.push(top);
        bottoms.push(bottom);
      }
      for (let i = 0; i + 1 < tops.length; i++) {
        const t0 = tops[i] as number;
        const t1 = tops[i + 1] as number;
        const b0 = bottoms[i] as number;
        const b1 = bottoms[i + 1] as number;
        indices.push(t0, t1, b1, t0, b1, b0);
      }
    };

    const lastColumn = columns.length - 1;
    const lastRow = rows.length - 1;

    const north: [number, number][] = [];
    for (let c = 0; c <= lastColumn; c++) north.push([c, 0]);
    addSkirtEdge(north, { x: 0, y: 0, z: -1 });

    const south: [number, number][] = [];
    for (let c = lastColumn; c >= 0; c--) south.push([c, lastRow]);
    addSkirtEdge(south, { x: 0, y: 0, z: 1 });

    const west: [number, number][] = [];
    for (let r = lastRow; r >= 0; r--) west.push([0, r]);
    addSkirtEdge(west, { x: -1, y: 0, z: 0 });

    const east: [number, number][] = [];
    for (let r = 0; r <= lastRow; r++) east.push([lastColumn, r]);
    addSkirtEdge(east, { x: 1, y: 0, z: 0 });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(normals), 3));
  geometry.setAttribute("aSplat", new THREE.BufferAttribute(Float32Array.from(splat), 4));
  geometry.setIndex(
    new THREE.BufferAttribute(
      positions.length / 3 > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices),
      1,
    ),
  );
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.terrain = {
    chunkId: chunk.id,
    lod,
    columns: columns.length,
    rows: rows.length,
    skirt,
  };

  return {
    geometry,
    lod,
    vertices: positions.length / 3,
    triangles: indices.length / 3,
    filledSamples: grid.filledSamples,
    prepared: grid,
  };
}

export function buildTerrainMesh(
  chunk: WorldChunk,
  material: THREE.Material,
  options: TerrainGeometryOptions = {},
): THREE.Mesh {
  const { geometry, lod } = buildTerrainGeometry(chunk, options);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `terrain:${chunk.id}:lod${lod}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

/**
 * Build all chunks as one group. Adjacent grids are wired automatically from
 * chunk ids so boundary normals stay continuous without extra caller work.
 */
export function buildTerrainGroup(
  chunks: readonly WorldChunk[],
  material: THREE.Material,
  options: TerrainGeometryOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  group.name = "terrain";
  const byId = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  for (const chunk of chunks) {
    let neighbours = options.neighbours;
    if (!neighbours) {
      const [columnText, rowText] = chunk.id.split(",");
      const column = Number(columnText);
      const row = Number(rowText);
      const heightmapAt = (dc: number, dr: number) =>
        byId.get(`${column + dc},${row + dr}`)?.terrain.heightmap;
      neighbours = {
        west: heightmapAt(-1, 0),
        east: heightmapAt(1, 0),
        north: heightmapAt(0, -1),
        south: heightmapAt(0, 1),
      };
    }
    group.add(buildTerrainMesh(chunk, material, { ...options, neighbours }));
  }
  return group;
}

/** Dispose geometry for every mesh in a group built by this module. */
export function disposeTerrainGroup(group: THREE.Group): void {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
}

export function disposeTerrainGeometry(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
}
