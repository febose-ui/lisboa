import type { BoundsXZ } from "../../src/contracts/coordinates";
import { CONTRACT_VERSION } from "../../src/contracts";
import type { NormalizedWorldData } from "../../src/contracts/geo";
import type { GeoRaster } from "../dem/geotiff";
import { buildHeightmap } from "./heightmap";
import type { HeightmapStats } from "./heightmap";
import { normalizeWorld } from "./normalize";
import type { NormalizeStats } from "./normalize";
import type { OverpassElement } from "./osm-types";
import { projectedExtent, verifyControlPoints } from "./projection";
import type { ControlCheck, ProjectedExtent } from "./projection";
import { buildSources } from "./provenance";

export interface NormalizeSourcesInput {
  readonly elements: readonly OverpassElement[];
  readonly raster: GeoRaster;
  readonly osmTimestamp: string | null;
  readonly stepMetres?: number;
}

export interface NormalizedSources {
  readonly world: NormalizedWorldData;
  readonly stats: NormalizeStats;
  readonly heightStats: HeightmapStats;
  readonly extent: ProjectedExtent;
  readonly bounds: BoundsXZ;
  readonly controlChecks: readonly ControlCheck[];
  readonly stepMetres: number;
}

/**
 * Turn raw OSM elements plus a DEM raster into the contract NormalizedWorldData.
 * Pure and deterministic: no network, no filesystem writes.
 */
export function normalizeSources(input: NormalizeSourcesInput): NormalizedSources {
  const stepMetres = input.stepMetres ?? 30;
  const extent = projectedExtent(stepMetres);
  const bounds = extent.snapped;
  const { heightmap, stats: heightStats } = buildHeightmap(input.raster, bounds, stepMetres);
  const sources = buildSources(input.osmTimestamp);
  const { world, stats } = normalizeWorld(input.elements, {
    bounds,
    heightmap,
    sources,
    contractVersion: CONTRACT_VERSION,
    clipWaterTo: bounds,
  });
  return {
    world,
    stats,
    heightStats,
    extent,
    bounds,
    controlChecks: verifyControlPoints(),
    stepMetres,
  };
}
