import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface DemFetchOptions {
  readonly cacheDir: string;
  readonly refresh?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly log?: (message: string) => void;
  readonly timeoutMs?: number;
}

export interface DemTileInfo {
  readonly tile: string;
  readonly url: string;
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly fetchedAt: string;
  readonly cached: boolean;
}

/** 1-degree Copernicus GLO-30 tile containing the LISBOA bbox. */
export const DEFAULT_DEM_TILE = "Copernicus_DSM_COG_10_N38_00_W010_00_DEM";

export function demTileUrl(tile: string): string {
  return `https://copernicus-dem-30m.s3.amazonaws.com/${tile}/${tile}.tif`;
}

export function demTileName(latitude: number, longitude: number): string {
  const lat = Math.floor(latitude);
  const lon = Math.floor(longitude);
  const latPart =
    lat >= 0 ? `N${String(lat).padStart(2, "0")}` : `S${String(-lat).padStart(2, "0")}`;
  const lonPart =
    lon >= 0 ? `E${String(lon).padStart(3, "0")}` : `W${String(-lon).padStart(3, "0")}`;
  return `Copernicus_DSM_COG_10_${latPart}_00_${lonPart}_00_DEM`;
}

async function writeAtomic(path: string, data: Uint8Array | string): Promise<void> {
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, data);
  await rename(temporary, path);
}

/** Download and cache a Copernicus GLO-30 GeoTIFF. */
export async function fetchDemTile(options: DemFetchOptions): Promise<DemTileInfo> {
  const log = options.log ?? (() => undefined);
  const tile = DEFAULT_DEM_TILE;
  const url = demTileUrl(tile);
  const path = join(options.cacheDir, `${tile}.tif`);
  const metaPath = join(options.cacheDir, `${tile}.meta.json`);

  if (options.refresh !== true && existsSync(path) && existsSync(metaPath)) {
    try {
      const meta = JSON.parse(await readFile(metaPath, "utf8")) as Omit<DemTileInfo, "cached">;
      const header = await readFile(path);
      if (header.length > 4 && header.toString("ascii", 0, 2) === "II") {
        log(`  cache hit ${tile} (${meta.bytes} bytes, ${meta.fetchedAt})`);
        // The recorded path is absolute, so it goes stale when a checkout moves.
        return { ...meta, path, cached: true };
      }
      log(`  cached DEM ${tile} is not a TIFF; refetching`);
    } catch (error) {
      log(`  cached DEM metadata unreadable (${(error as Error).message}); refetching`);
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 300_000;
  const failures: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    log(`  GET ${url} attempt ${attempt}`);
    const started = Date.now();
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": "LISBOA-W01-geodata/0.1 (local single-operator build)" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        failures.push(`HTTP ${response.status} ${response.statusText}`);
        continue;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 1024 || bytes[0] !== 0x49 || bytes[1] !== 0x49) {
        failures.push(`unexpected payload (${bytes.length} bytes, not a little-endian TIFF)`);
        continue;
      }
      await mkdir(options.cacheDir, { recursive: true });
      await writeAtomic(path, bytes);
      const info: DemTileInfo = {
        tile,
        url,
        path,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        fetchedAt: new Date().toISOString(),
        cached: false,
      };
      await writeAtomic(metaPath, JSON.stringify(info, null, 2));
      log(`  ok ${tile}: ${bytes.length} bytes in ${Date.now() - started} ms`);
      return info;
    } catch (error) {
      failures.push((error as Error).message);
      log(`  failed ${tile}: ${(error as Error).message}`);
    }
  }
  throw new Error(
    `Copernicus DEM download failed for ${tile}:\n${failures.map((f) => `  - ${f}`).join("\n")}`,
  );
}
