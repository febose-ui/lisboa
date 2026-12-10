import type { BoundsXZ } from "../../src/contracts/coordinates";
import type { GeoSource } from "../../src/contracts/geo";
import type { ControlCheck } from "./projection";
import type { FetchRecord } from "./fetch";
import type { HeightmapStats } from "./heightmap";
import type { NormalizeStats } from "./normalize";

export const GENERATOR = "lisboa-w01-geodata/0.1.0";

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const OSM_LICENSE = "Open Data Commons Open Database License (ODbL) 1.0";
export const OSM_URL = "https://www.openstreetmap.org/copyright";

export const DEM_ATTRIBUTION =
  "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved";
export const DEM_LICENSE =
  "Copernicus DEM GLO-30: free and open, attribution required (ESA Copernicus DEM licence)";
export const DEM_URL =
  "https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM";
export const DEM_VERTICAL_DATUM =
  "EGM2008 orthometric height (Copernicus GLO-30 DSM); Y metres are preserved as supplied by the source";

export function buildSources(osmTimestamp: string | null): GeoSource[] {
  return [
    {
      name: "OpenStreetMap",
      url: OSM_URL,
      license: OSM_LICENSE,
      attribution: OSM_ATTRIBUTION,
      ...(osmTimestamp !== null ? { version: `osm_base ${osmTimestamp}` } : {}),
    },
    {
      name: "Copernicus GLO-30 Digital Surface Model",
      url: DEM_URL,
      license: DEM_LICENSE,
      attribution: DEM_ATTRIBUTION,
      version: "Copernicus_DSM_COG_10_N38_00_W010_00_DEM (2021 release, 1 arc-second)",
    },
  ];
}

export interface DemProvenance {
  readonly tile: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly fetchedAt: string;
  readonly cached: boolean;
  readonly window: {
    readonly minLon: number;
    readonly minLat: number;
    readonly maxLon: number;
    readonly maxLat: number;
  };
  readonly verticalDatum: string;
}

export interface WorldMeta {
  readonly generator: string;
  readonly generatedAt: string;
  readonly contractVersion: string;
  readonly geographicBounds: {
    readonly south: number;
    readonly west: number;
    readonly north: number;
    readonly east: number;
  };
  readonly bounds: BoundsXZ;
  readonly projection: {
    readonly crs: string;
    readonly origin: { readonly latitude: number; readonly longitude: number };
    readonly controlPoints: readonly ControlCheck[];
    readonly maxErrorMm: number;
  };
  readonly sources: readonly GeoSource[];
  readonly osm: {
    readonly timestamp: string | null;
    readonly elements: number;
    readonly bytes: number;
    readonly requests: number;
    readonly layers: readonly FetchRecord[];
  };
  readonly dem: DemProvenance;
  readonly heightmap: HeightmapStats & { readonly stepMetres: number };
  readonly counts: NormalizeStats;
  readonly output: { readonly path: string; readonly bytes: number; readonly sha256: string };
  readonly elapsedMs: number;
  readonly notes: readonly string[];
}
