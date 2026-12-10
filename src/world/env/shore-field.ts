import * as THREE from "three";
import type { BoundsXZ, WorldChunk, Vec2 } from "../../contracts";

/**
 * Distance-to-shore field for water shading.
 *
 * The depth tint and shoreline foam need to know how far a water fragment is
 * from land. Computing that from one tile's clipped polygons produces a false
 * shoreline on every tile edge. This field rasterises the union of the loaded
 * water polygons and runs a chamfer distance transform, so the value is a
 * property of the loaded world, not of the tile that happened to draw it.
 *
 * The field is rebuilt when the loaded chunk set changes (not per frame). The
 * encoded texture is sampled in world space by the water shader.
 */

export interface ShoreFieldOptions {
  /** Target cell size in metres. Raised automatically when the extent is huge. */
  readonly cellSize?: number;
  /** Distance in metres stored at full white in the texture. */
  readonly maxDistance?: number;
  /** Reject fields above this many cells by coarsening. Default 512². */
  readonly maxCells?: number;
}

export interface ShoreFieldStats {
  readonly columns: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly waterCells: number;
  readonly landCells: number;
  readonly maxDistance: number;
  readonly rebuildMs: number;
}

export interface ShoreFieldChunk {
  readonly bounds: BoundsXZ;
  readonly water: WorldChunk["water"];
}

const DEFAULT_CELL_SIZE = 10;
const DEFAULT_MAX_DISTANCE = 140;
const DEFAULT_MAX_CELLS = 512 * 512;

const DIAGONAL = Math.SQRT2;

export class WaterShoreField {
  readonly texture: THREE.DataTexture;
  private readonly options: Required<ShoreFieldOptions>;
  private columns = 0;
  private rows = 0;
  private originX = 0;
  private originZ = 0;
  private spanX = 0;
  private spanZ = 0;
  private cellSize = DEFAULT_CELL_SIZE;
  private mask = new Uint8Array(0);
  private distances = new Float32Array(0);
  private statsValue: ShoreFieldStats = {
    columns: 0,
    rows: 0,
    cellSize: DEFAULT_CELL_SIZE,
    waterCells: 0,
    landCells: 0,
    maxDistance: DEFAULT_MAX_DISTANCE,
    rebuildMs: 0,
  };

  constructor(options: ShoreFieldOptions = {}) {
    this.options = {
      cellSize: options.cellSize ?? DEFAULT_CELL_SIZE,
      maxDistance: options.maxDistance ?? DEFAULT_MAX_DISTANCE,
      maxCells: options.maxCells ?? DEFAULT_MAX_CELLS,
    };
    const data = new Uint8Array(1);
    this.texture = new THREE.DataTexture(data, 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.name = "tagus-shore-distance";
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.flipY = false;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  get stats(): ShoreFieldStats {
    return this.statsValue;
  }

  get bounds(): BoundsXZ | undefined {
    if (this.columns === 0 || this.rows === 0) return undefined;
    return {
      minX: this.originX,
      minZ: this.originZ,
      maxX: this.originX + this.spanX,
      maxZ: this.originZ + this.spanZ,
    };
  }

  /**
   * Rebuild from the currently loaded chunks. Returns the new stats. Cheap for
   * a streamed neighbourhood; callers should only invoke it on set changes.
   */
  rebuild(chunks: readonly ShoreFieldChunk[]): ShoreFieldStats {
    const started = performance.now();
    let minX = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const chunk of chunks) {
      if (chunk.bounds.minX < minX) minX = chunk.bounds.minX;
      if (chunk.bounds.minZ < minZ) minZ = chunk.bounds.minZ;
      if (chunk.bounds.maxX > maxX) maxX = chunk.bounds.maxX;
      if (chunk.bounds.maxZ > maxZ) maxZ = chunk.bounds.maxZ;
    }
    if (!Number.isFinite(minX) || maxX <= minX || maxZ <= minZ) {
      this.columns = 0;
      this.rows = 0;
      this.statsValue = {
        columns: 0,
        rows: 0,
        cellSize: this.options.cellSize,
        waterCells: 0,
        landCells: 0,
        maxDistance: this.options.maxDistance,
        rebuildMs: performance.now() - started,
      };
      this.uploadTexture();
      return this.statsValue;
    }

    let cellSize = this.options.cellSize;
    let columns = Math.max(2, Math.ceil((maxX - minX) / cellSize) + 1);
    let rows = Math.max(2, Math.ceil((maxZ - minZ) / cellSize) + 1);
    while (columns * rows > this.options.maxCells) {
      cellSize *= 2;
      columns = Math.max(2, Math.ceil((maxX - minX) / cellSize) + 1);
      rows = Math.max(2, Math.ceil((maxZ - minZ) / cellSize) + 1);
    }

    this.originX = minX;
    this.originZ = minZ;
    this.cellSize = cellSize;
    this.columns = columns;
    this.rows = rows;
    this.spanX = (columns - 1) * cellSize;
    this.spanZ = (rows - 1) * cellSize;

    const mask = new Uint8Array(columns * rows);
    for (const chunk of chunks) {
      for (const area of chunk.water) {
        this.rasteriseArea(area, mask, chunk.bounds);
      }
    }
    this.mask = mask;

    const distances = new Float32Array(columns * rows);
    let waterCells = 0;
    let landCells = 0;
    for (let index = 0; index < mask.length; index++) {
      if (mask[index] === 1) {
        distances[index] = Number.MAX_VALUE;
        waterCells++;
      } else {
        landCells++;
      }
    }

    if (waterCells > 0 && landCells === 0) {
      // Fully-enclosed water coverage: no land to measure from.
      distances.fill(this.options.maxDistance);
    } else if (waterCells > 0) {
      this.chamfer(distances, columns, rows);
    }
    this.distances = distances;

    this.statsValue = {
      columns,
      rows,
      cellSize,
      waterCells,
      landCells,
      maxDistance: this.options.maxDistance,
      rebuildMs: performance.now() - started,
    };
    this.uploadTexture();
    return this.statsValue;
  }

  /** Bilinear distance in metres, or undefined outside the field. */
  distanceAt(x: number, z: number): number | undefined {
    if (this.columns < 2 || this.rows < 2) return undefined;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return undefined;
    const u = (x - this.originX) / this.cellSize;
    const v = (z - this.originZ) / this.cellSize;
    if (u < 0 || v < 0 || u > this.columns - 1 || v > this.rows - 1) return undefined;
    const column = Math.min(this.columns - 2, Math.floor(u));
    const row = Math.min(this.rows - 2, Math.floor(v));
    const tx = u - column;
    const tz = v - row;
    const at = (c: number, r: number) => this.distances[r * this.columns + c] as number;
    const top = at(column, row) * (1 - tx) + at(column + 1, row) * tx;
    const bottom = at(column, row + 1) * (1 - tx) + at(column + 1, row + 1) * tx;
    return Math.min(this.options.maxDistance, top * (1 - tz) + bottom * tz);
  }

  isWater(x: number, z: number): boolean | undefined {
    if (this.columns < 1 || this.rows < 1) return undefined;
    const column = Math.round((x - this.originX) / this.cellSize);
    const row = Math.round((z - this.originZ) / this.cellSize);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return undefined;
    return this.mask[row * this.columns + column] === 1;
  }

  dispose(): void {
    this.texture.dispose();
  }

  private rasteriseArea(
    area: WorldChunk["water"][number],
    mask: Uint8Array,
    bounds: BoundsXZ,
  ): void {
    const outer = area.footprint.outer;
    if (outer.length < 3) return;
    const rings = [outer, ...area.footprint.holes.filter((hole) => hole.length >= 3)];
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const point of rings.flat()) {
      if (point.z < minZ) minZ = point.z;
      if (point.z > maxZ) maxZ = point.z;
    }
    const startRow = Math.max(
      0,
      Math.floor((Math.max(minZ, bounds.minZ) - this.originZ) / this.cellSize),
    );
    const endRow = Math.min(
      this.rows - 1,
      Math.ceil((Math.min(maxZ, bounds.maxZ) - this.originZ) / this.cellSize),
    );
    const intersections: number[] = [];
    for (let row = startRow; row <= endRow; row++) {
      const z = this.originZ + row * this.cellSize;
      intersections.length = 0;
      for (const ring of rings) {
        for (let index = 0; index < ring.length; index++) {
          const a = ring[index] as Vec2;
          const b = ring[(index + 1) % ring.length] as Vec2;
          if (a.z > z === b.z > z) continue;
          const x = a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x);
          intersections.push(x);
        }
      }
      if (intersections.length < 2) continue;
      intersections.sort((a, b) => a - b);
      for (let index = 0; index + 1 < intersections.length; index += 2) {
        const from = intersections[index] as number;
        const to = intersections[index + 1] as number;
        let start = Math.ceil((from - this.originX) / this.cellSize);
        let end = Math.floor((to - this.originX) / this.cellSize);
        start = Math.max(0, start);
        end = Math.min(this.columns - 1, end);
        for (let column = start; column <= end; column++) {
          const x = this.originX + column * this.cellSize;
          if (x < from || x > to) continue;
          mask[row * this.columns + column] = 1;
        }
      }
    }
    // Points exactly on the polygon boundary are water; the scanline test above
    // can miss a cell centre that lands precisely on a horizontal edge.
    for (const point of outer) {
      const column = Math.round((point.x - this.originX) / this.cellSize);
      const row = Math.round((point.z - this.originZ) / this.cellSize);
      if (column >= 0 && row >= 0 && column < this.columns && row < this.rows) {
        mask[row * this.columns + column] = 1;
      }
    }
  }

  /** Two-pass 3-4/5-7 chamfer distance in cell units, scaled to metres. */
  private chamfer(distances: Float32Array, columns: number, rows: number): void {
    const at = (column: number, row: number) => distances[row * columns + column] as number;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column;
        let value = distances[index] as number;
        if (value === 0) continue;
        if (column > 0) value = Math.min(value, (at(column - 1, row) as number) + 1);
        if (row > 0) {
          value = Math.min(value, (at(column, row - 1) as number) + 1);
          if (column > 0) {
            value = Math.min(value, (at(column - 1, row - 1) as number) + DIAGONAL);
          }
          if (column + 1 < columns) {
            value = Math.min(value, (at(column + 1, row - 1) as number) + DIAGONAL);
          }
        }
        distances[index] = value;
      }
    }
    for (let row = rows - 1; row >= 0; row--) {
      for (let column = columns - 1; column >= 0; column--) {
        const index = row * columns + column;
        let value = distances[index] as number;
        if (value === 0) continue;
        if (column + 1 < columns) value = Math.min(value, (at(column + 1, row) as number) + 1);
        if (row + 1 < rows) {
          value = Math.min(value, (at(column, row + 1) as number) + 1);
          if (column + 1 < columns) {
            value = Math.min(value, (at(column + 1, row + 1) as number) + DIAGONAL);
          }
          if (column > 0) {
            value = Math.min(value, (at(column - 1, row + 1) as number) + DIAGONAL);
          }
        }
        distances[index] = value;
      }
    }
    const scale = this.cellSize;
    for (let index = 0; index < distances.length; index++) {
      distances[index] = Math.min(this.options.maxDistance, (distances[index] as number) * scale);
    }
  }

  /**
   * WebGL2 textures use immutable storage, so a resized image must release the
   * old allocation first; otherwise the upload overflows the previous size.
   */
  private setImage(data: Uint8Array, width: number, height: number): void {
    const previous = this.texture.image as { width?: number; height?: number } | undefined;
    if (previous && (previous.width !== width || previous.height !== height)) {
      this.texture.dispose();
    }
    this.texture.image = { data, width, height };
    this.texture.needsUpdate = true;
  }

  private uploadTexture(): void {
    if (this.columns < 1 || this.rows < 1) {
      this.setImage(new Uint8Array(1), 1, 1);
      return;
    }
    const data = new Uint8Array(this.columns * this.rows);
    const scale = 255 / this.options.maxDistance;
    for (let index = 0; index < data.length; index++) {
      data[index] = Math.max(
        0,
        Math.min(255, Math.round((this.distances[index] as number) * scale)),
      );
    }
    this.setImage(data, this.columns, this.rows);
  }
}
