import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GEOGRAPHIC_BOUNDS, ORIGIN } from "../../src/contracts/coordinates";
import { CONTRACT_VERSION } from "../../src/contracts";
import { fetchDemTile } from "../dem/fetch";
import { readGeoTiffWindow } from "../dem/geotiff";
import { DEFAULT_OVERPASS_ENDPOINTS, fetchOsmLayers } from "./fetch";
import { normalizeSources } from "./pipeline";
import { buildPreview } from "./preview";
import { DEM_VERTICAL_DATUM, GENERATOR, buildSources } from "./provenance";
import type { WorldMeta } from "./provenance";
import { verifyControlPoints } from "./projection";

interface CliOptions {
  command: "world" | "fetch" | "verify" | "help";
  refresh: boolean;
  quiet: boolean;
  stepMetres: number;
  outPath: string;
  previewPath: string;
  metaPath: string;
  osmCacheDir: string;
  demCacheDir: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");

function defaultOptions(): CliOptions {
  return {
    command: "world",
    refresh: false,
    quiet: false,
    stepMetres: 30,
    outPath: join(ROOT, ".cache/world/normalized-world.json"),
    previewPath: join(ROOT, ".cache/world/preview.json"),
    metaPath: join(ROOT, ".cache/world/world.meta.json"),
    osmCacheDir: join(ROOT, ".cache/osm"),
    demCacheDir: join(ROOT, ".cache/dem"),
  };
}

function usage(): string {
  return [
    "LISBOA W01 geodata pipeline",
    "",
    "Usage: node tools/osm/cli.mjs [command] [options]",
    "",
    "Commands:",
    "  world    fetch/cache sources, normalize, write world JSON + preview + meta (default)",
    "  fetch    only download/cache the OSM layers and Copernicus DEM tile",
    "  verify   print projection control-point checks",
    "",
    "Options:",
    "  --out <path>        full NormalizedWorldData JSON (default .cache/world/normalized-world.json)",
    "  --preview <path>    simplified demo JSON (default .cache/world/preview.json)",
    "  --meta <path>       provenance JSON (default .cache/world/world.meta.json)",
    "  --step <metres>     heightmap sample spacing (default 30)",
    "  --osm-cache <dir>   Overpass response cache (default .cache/osm)",
    "  --dem-cache <dir>   GeoTIFF cache (default .cache/dem)",
    "  --refresh           ignore cached source responses and download again",
    "  --quiet             only print the final summary",
    "",
    `Overpass endpoints (fallback order): ${DEFAULT_OVERPASS_ENDPOINTS.join(", ")}`,
  ].join("\n");
}

function parseArguments(argv: readonly string[]): CliOptions {
  const options = { ...defaultOptions() } as CliOptions & {
    command: CliOptions["command"];
    stepMetres: number;
    outPath: string;
    previewPath: string;
    metaPath: string;
    osmCacheDir: string;
    demCacheDir: string;
  };
  const args = [...argv];
  const first = args[0];
  if (first !== undefined && !first.startsWith("-")) {
    if (first === "world" || first === "fetch" || first === "verify" || first === "help") {
      options.command = first;
    } else {
      throw new Error(`unknown command "${first}"`);
    }
    args.shift();
  }
  const absolute = (path: string): string =>
    isAbsolute(path) ? path : resolve(process.cwd(), path);
  while (args.length > 0) {
    const flag = args.shift();
    if (flag === undefined) break;
    switch (flag) {
      case "--refresh":
        options.refresh = true;
        break;
      case "--quiet":
        options.quiet = true;
        break;
      case "--out":
        options.outPath = absolute(args.shift() ?? "");
        break;
      case "--preview":
        options.previewPath = absolute(args.shift() ?? "");
        break;
      case "--meta":
        options.metaPath = absolute(args.shift() ?? "");
        break;
      case "--step": {
        const value = Number.parseFloat(args.shift() ?? "");
        if (!Number.isFinite(value) || value <= 0)
          throw new Error("--step needs a positive number");
        options.stepMetres = value;
        break;
      }
      case "--osm-cache":
        options.osmCacheDir = absolute(args.shift() ?? "");
        break;
      case "--dem-cache":
        options.demCacheDir = absolute(args.shift() ?? "");
        break;
      case "--help":
        options.command = "help";
        break;
      default:
        throw new Error(`unknown option "${flag}"`);
    }
  }
  return options;
}

async function writeAtomic(path: string, data: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, data);
  await rename(temporary, path);
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  const log = options.quiet ? () => undefined : (message: string) => console.log(message);

  if (options.command === "help") {
    console.log(usage());
    return;
  }

  if (options.command === "verify") {
    const checks = verifyControlPoints();
    let max = 0;
    for (const check of checks) {
      max = Math.max(max, check.errorMm);
      console.log(
        `${check.name}: expected ${check.expected.easting.toFixed(3)}, ${check.expected.northing.toFixed(3)} | ` +
          `computed ${check.computed.easting.toFixed(3)}, ${check.computed.northing.toFixed(3)} | ` +
          `${(check.errorMm * 1000).toFixed(1)} µm`,
      );
    }
    console.log(`max control-point error: ${(max * 1000).toFixed(1)} µm`);
    return;
  }

  const started = Date.now();
  const osmResult = await fetchOsmLayers({
    cacheDir: options.osmCacheDir,
    refresh: options.refresh,
    log,
  });
  const demTile = await fetchDemTile({
    cacheDir: options.demCacheDir,
    refresh: options.refresh,
    log,
  });

  if (options.command === "fetch") {
    console.log(
      `Fetched/cached ${osmResult.elements.length} OSM elements (${osmResult.records.length} layers, ` +
        `${formatBytes(osmResult.bytes)}, osm base ${osmResult.osmTimestamp ?? "unknown"}) and DEM ` +
        `${demTile.tile} (${formatBytes(demTile.bytes)}, sha256 ${demTile.sha256.slice(0, 12)}…).`,
    );
    return;
  }

  log(
    `Reading DEM window ${GEOGRAPHIC_BOUNDS.south}..${GEOGRAPHIC_BOUNDS.north} N, ` +
      `${GEOGRAPHIC_BOUNDS.west}..${GEOGRAPHIC_BOUNDS.east} E`,
  );
  // Pad the requested window so the heightmap's outward-snapped grid edges
  // still fall inside the raster (the snap can move bounds by up to one step).
  const demPaddingDegrees = 0.01;
  const raster = readGeoTiffWindow(await readFile(demTile.path), {
    minLon: GEOGRAPHIC_BOUNDS.west - demPaddingDegrees,
    minLat: GEOGRAPHIC_BOUNDS.south - demPaddingDegrees,
    maxLon: GEOGRAPHIC_BOUNDS.east + demPaddingDegrees,
    maxLat: GEOGRAPHIC_BOUNDS.north + demPaddingDegrees,
  });
  log(`DEM window ${raster.width}x${raster.height} samples at ${raster.cellSizeLon.toFixed(7)}°`);

  const normalized = normalizeSources({
    elements: osmResult.elements,
    raster,
    osmTimestamp: osmResult.osmTimestamp,
    stepMetres: options.stepMetres,
  });
  const { world, stats, heightStats } = normalized;

  const worldJson = JSON.stringify(world);
  const worldBytes = Buffer.byteLength(worldJson);
  const worldSha = sha256(worldJson);
  await writeAtomic(options.outPath, worldJson);

  const generatedAt = new Date().toISOString();
  const preview = buildPreview(world, stats, { generatedAt });
  const previewJson = JSON.stringify(preview);
  await writeAtomic(options.previewPath, previewJson);

  const maxControlErrorMm = normalized.controlChecks.reduce(
    (max, check) => Math.max(max, check.errorMm),
    0,
  );
  const elapsedMs = Date.now() - started;
  const meta: WorldMeta = {
    generator: GENERATOR,
    generatedAt,
    contractVersion: CONTRACT_VERSION,
    geographicBounds: GEOGRAPHIC_BOUNDS,
    bounds: world.bounds,
    projection: {
      crs: "EPSG:32629",
      origin: ORIGIN,
      controlPoints: normalized.controlChecks,
      maxErrorMm: maxControlErrorMm,
    },
    sources: buildSources(osmResult.osmTimestamp),
    osm: {
      timestamp: osmResult.osmTimestamp,
      elements: osmResult.elements.length,
      bytes: osmResult.bytes,
      requests: osmResult.requests,
      layers: osmResult.records,
    },
    dem: {
      tile: demTile.tile,
      url: demTile.url,
      bytes: demTile.bytes,
      sha256: demTile.sha256,
      fetchedAt: demTile.fetchedAt,
      cached: demTile.cached,
      window: {
        minLon: raster.minLon,
        minLat: raster.minLat,
        maxLon: raster.maxLon,
        maxLat: raster.maxLat,
      },
      verticalDatum: DEM_VERTICAL_DATUM,
    },
    heightmap: { ...heightStats, stepMetres: options.stepMetres },
    counts: stats,
    output: { path: options.outPath, bytes: worldBytes, sha256: worldSha },
    elapsedMs,
    notes: [
      "Water polygons are clipped to the world bounds; the Tagus estuary comes from OSM natural=water polygons (coastline ways are not polygonized).",
      `Heightmap samples every ${options.stepMetres} m in the local metric frame, bilinearly sampled from Copernicus GLO-30.`,
      `Projection control points agree with pinned proj4 2.23.0 references to ${(maxControlErrorMm * 1000).toFixed(1)} µm.`,
      "Caches and generated outputs under .cache/ are intentionally excluded from Git; pass --out/--preview/--meta to place them elsewhere.",
    ],
  };
  const metaJson = JSON.stringify(meta, null, 2);
  await writeAtomic(options.metaPath, `${metaJson}\n`);

  console.log("");
  console.log(`LISBOA normalized world (contract ${CONTRACT_VERSION})`);
  console.log(`  output        ${options.outPath} (${formatBytes(worldBytes)})`);
  console.log(
    `  preview       ${options.previewPath} (${formatBytes(Buffer.byteLength(previewJson))})`,
  );
  console.log(`  meta          ${options.metaPath}`);
  console.log(
    `  bounds        X ${world.bounds.minX.toFixed(1)}..${world.bounds.maxX.toFixed(1)} m, Z ${world.bounds.minZ.toFixed(1)}..${world.bounds.maxZ.toFixed(1)} m`,
  );
  console.log(`  roads         ${stats.roads} ways / ${stats.roadVertices} vertices`);
  console.log(`  buildings     ${stats.buildings} footprints / ${stats.buildingVertices} vertices`);
  console.log(`  landuse       ${stats.landuse} areas`);
  console.log(`  water         ${stats.water} polygons (${stats.waterPolygonsClipped} clipped)`);
  console.log(`  rail          ${stats.rail} lines`);
  console.log(`  pois          ${stats.pois} points`);
  console.log(
    `  heightmap     ${heightStats.columns}x${heightStats.rows} samples, missing ${heightStats.missing}, ` +
      `min ${heightStats.minMetres ?? "?"} m, max ${heightStats.maxMetres ?? "?"} m`,
  );
  console.log(`  OSM base      ${osmResult.osmTimestamp ?? "unknown"}`);
  console.log(`  control error ${(maxControlErrorMm * 1000).toFixed(1)} µm`);
  console.log(`  elapsed       ${elapsedMs} ms`);
}

main().catch((error: unknown) => {
  console.error(`error: ${(error as Error).message}`);
  process.exitCode = 1;
});
