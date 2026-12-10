import type { BoundsXZ } from "../../src/contracts/coordinates";
import type { HeightGrid } from "../../src/contracts/geo";
import { localToGeographic } from "./projection";
import type { GeoRaster } from "../dem/geotiff";
import { sampleBilinear } from "../dem/geotiff";

export interface HeightmapStats {
  readonly columns: number;
  readonly rows: number;
  readonly samples: number;
  readonly missing: number;
  readonly minMetres: number | null;
  readonly maxMetres: number | null;
  readonly meanMetres: number | null;
}

export interface HeightmapResult {
  readonly heightmap: HeightGrid;
  readonly stats: HeightmapStats;
}

/**
 * Sample the Copernicus DEM on a regular local-metre grid.
 *
 * Contract semantics: bounds are inclusive sample extents, samples are
 * row-major from minZ/minX, and missing source elevation is null.
 */
export function buildHeightmap(
  raster: GeoRaster,
  bounds: BoundsXZ,
  stepMetres: number,
): HeightmapResult {
  if (stepMetres <= 0) throw new Error("heightmap step must be positive");
  const columns = Math.round((bounds.maxX - bounds.minX) / stepMetres) + 1;
  const rows = Math.round((bounds.maxZ - bounds.minZ) / stepMetres) + 1;
  if (columns < 2 || rows < 2)
    throw new Error("heightmap bounds are too small for the requested step");

  const samples: (number | null)[] = new Array<number | null>(columns * rows);
  let missing = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;
  let count = 0;

  for (let row = 0; row < rows; row += 1) {
    const z = bounds.minZ + row * stepMetres;
    for (let column = 0; column < columns; column += 1) {
      const x = bounds.minX + column * stepMetres;
      const geographic = localToGeographic({ x, z });
      const value = sampleBilinear(raster, geographic.longitude, geographic.latitude);
      if (value === null) {
        samples[row * columns + column] = null;
        missing += 1;
      } else {
        const rounded = Math.round(value * 100) / 100;
        samples[row * columns + column] = rounded;
        min = Math.min(min, rounded);
        max = Math.max(max, rounded);
        sum += rounded;
        count += 1;
      }
    }
  }

  return {
    heightmap: {
      bounds,
      columns,
      rows,
      samples,
    },
    stats: {
      columns,
      rows,
      samples: columns * rows,
      missing,
      minMetres: count > 0 ? min : null,
      maxMetres: count > 0 ? max : null,
      meanMetres: count > 0 ? Math.round((sum / count) * 100) / 100 : null,
    },
  };
}
