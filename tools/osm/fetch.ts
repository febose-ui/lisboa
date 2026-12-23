import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { GEOGRAPHIC_BOUNDS } from "../../src/contracts/coordinates";
import { elementKey, parseOverpassResponse } from "./osm-types";
import type { OverpassElement } from "./osm-types";

export interface Bbox {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

export interface FetchRecord {
  readonly key: string;
  readonly group: string;
  readonly bbox: Bbox;
  readonly query: string;
  readonly endpoint: string;
  readonly fetchedAt: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly osmTimestamp: string | null;
  readonly generator: string | null;
  readonly elements: number;
  readonly cached: boolean;
}

export interface FetchSummary {
  readonly elements: readonly OverpassElement[];
  readonly records: readonly FetchRecord[];
  readonly requests: number;
  readonly bytes: number;
  readonly osmTimestamp: string | null;
}

export interface FetchOptions {
  readonly cacheDir: string;
  readonly refresh?: boolean;
  readonly endpoints?: readonly string[];
  readonly fetchImpl?: typeof fetch;
  readonly attemptTimeoutMs?: number;
  readonly attemptsPerEndpoint?: number;
  readonly retryDelayMs?: number;
  readonly jobDelayMs?: number;
  readonly maxSplitDepth?: number;
  readonly log?: (message: string) => void;
}

export const OVERPASS_USER_AGENT = "LISBOA-W01-geodata/0.1 (local single-operator build; OSM ODbL)";

// The Overpass deployment rejects requests without a descriptive User-Agent
// (HTTP 406/502), and the public main hosts intermittently return 502 or reset
// connections at capacity. The nightly Europe extract is tried first, with the
// public hosts and older global mirrors as fallbacks.
export const DEFAULT_OVERPASS_ENDPOINTS: readonly string[] = [
  "https://ovp.dresel.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://z.overpass-api.de/api/interpreter",
  "https://maps.vk.com/osm/tools/overpass/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

const TERRAIN_NATURAL = "wood|scrub|grass|heath|bare_rock|beach|sand|wetland|grassland|shingle|mud";
const POLYGON_LEISURE =
  "park|garden|pitch|playground|golf_course|nature_reserve|stadium|sports_centre|track";

export function formatBbox({ south, west, north, east }: Bbox): string {
  return `${south},${west},${north},${east}`;
}

export function splitBbox(bbox: Bbox, columns: number, rows: number): Bbox[] {
  const result: Bbox[] = [];
  const latitudeStep = (bbox.north - bbox.south) / rows;
  const longitudeStep = (bbox.east - bbox.west) / columns;
  const round = (value: number): number => Math.round(value * 1e9) / 1e9;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      result.push({
        south: round(bbox.south + row * latitudeStep),
        north: round(bbox.south + (row + 1) * latitudeStep),
        west: round(bbox.west + column * longitudeStep),
        east: round(bbox.west + (column + 1) * longitudeStep),
      });
    }
  }
  return result;
}

export type QueryGroup =
  "roads" | "buildings" | "areas" | "pois" | "waterways" | "waterrelations" | "watermembers";

export function buildQuery(group: QueryGroup, bbox: Bbox): string {
  const area = `(${formatBbox(bbox)})`;
  const statements: string[] = [];
  if (group === "roads") {
    statements.push(
      `way["highway"]${area};`,
      `way["railway"~"^(rail|tram|light_rail|subway|narrow_gauge|funicular|monorail)$"]${area};`,
    );
  } else if (group === "buildings") {
    statements.push(`way["building"]${area};`, `relation["building"]${area};`);
  } else if (group === "areas") {
    statements.push(
      `way["landuse"]${area};`,
      `relation["landuse"]${area};`,
      `way["natural"~"^(${TERRAIN_NATURAL})$"]${area};`,
      `relation["natural"~"^(${TERRAIN_NATURAL})$"]${area};`,
      `way["leisure"~"^(${POLYGON_LEISURE})$"]${area};`,
      `relation["leisure"~"^(${POLYGON_LEISURE})$"]${area};`,
    );
  } else if (group === "pois") {
    for (const key of ["amenity", "tourism", "historic", "leisure", "shop", "office", "craft"]) {
      statements.push(`node["${key}"]${area};`, `way["${key}"]${area};`);
    }
    statements.push(
      `node["public_transport"="station"]${area};`,
      `node["railway"~"^(station|halt|tram_stop)$"]${area};`,
      `way["railway"="station"]${area};`,
    );
  } else if (group === "waterways" || group === "waterrelations") {
    const prefix = group === "waterways" ? "way" : "relation";
    statements.push(
      `${prefix}["natural"="water"]${area};`,
      `${prefix}["waterway"~"^(riverbank|dock)$"]${area};`,
      `${prefix}["landuse"~"^(reservoir|basin)$"]${area};`,
    );
  } else {
    throw new Error("water-member queries are built from relationship ids, not a bbox");
  }
  // Water relations are fetched without member geometry; their (possibly very
  // large) member ways are then requested by id in small batches.
  const output = group === "waterrelations" ? "out body;" : "out body geom;";
  return `[out:json][timeout:300];\n(\n  ${statements.join("\n  ")}\n);\n${output}`;
}

export function buildWayIdQuery(ids: readonly number[]): string {
  return `[out:json][timeout:180];\nway(id:${ids.join(",")});\nout body geom;`;
}

export function queryCacheKey(group: QueryGroup, bbox: Bbox): string {
  const format = (value: number): string => value.toFixed(6).replace(/\./u, "_").replace(/-/u, "m");
  return `${group}-${format(bbox.south)}-${format(bbox.west)}-${format(bbox.north)}-${format(bbox.east)}`;
}

interface CachedMeta {
  readonly key: string;
  readonly group: string;
  readonly bbox: Bbox;
  readonly query: string;
  readonly endpoint: string;
  readonly fetchedAt: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly osmTimestamp: string | null;
  readonly generator: string | null;
  readonly elements: number;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

async function writeAtomic(path: string, data: string): Promise<void> {
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, data);
  await rename(temporary, path);
}

async function readCached(
  cacheDir: string,
  key: string,
  log: (message: string) => void,
): Promise<{ elements: OverpassElement[]; meta: CachedMeta } | null> {
  const dataPath = join(cacheDir, `${key}.json`);
  const metaPath = join(cacheDir, `${key}.meta.json`);
  if (!existsSync(dataPath) || !existsSync(metaPath)) return null;
  try {
    const [text, metaText] = await Promise.all([
      readFile(dataPath, "utf8"),
      readFile(metaPath, "utf8"),
    ]);
    const meta = JSON.parse(metaText) as CachedMeta;
    const response = parseOverpassResponse(text, `cache ${key}`);
    log(`  cache hit ${key} (${meta.bytes} bytes, ${meta.fetchedAt})`);
    return { elements: [...response.elements], meta };
  } catch (error) {
    log(`  cache ${key} is unusable (${(error as Error).message}); refetching`);
    return null;
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, milliseconds);
  });
}

async function requestOne(
  query: string,
  key: string,
  group: QueryGroup,
  bbox: Bbox,
  options: FetchOptions,
  log: (message: string) => void,
): Promise<{ elements: OverpassElement[]; meta: CachedMeta }> {
  const endpoints = options.endpoints ?? DEFAULT_OVERPASS_ENDPOINTS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.attemptTimeoutMs ?? 120_000;
  const attempts = options.attemptsPerEndpoint ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 2_000;
  const failures: string[] = [];

  for (const endpoint of endpoints) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      log(`  GET ${endpoint} [${key}] attempt ${attempt}`);
      const started = Date.now();
      try {
        const response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": OVERPASS_USER_AGENT,
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await response.text();
        if (!response.ok) {
          const failure = `${endpoint}: HTTP ${response.status} ${text.slice(0, 140).replace(/\s+/gu, " ")}`;
          failures.push(failure);
          log(`  failed ${key}: ${failure}`);
          if (attempt < attempts) await sleep(retryDelayMs * attempt);
          continue;
        }
        const parsed = parseOverpassResponse(text, endpoint);
        const elapsed = Date.now() - started;
        const meta: CachedMeta = {
          key,
          group,
          bbox,
          query,
          endpoint,
          fetchedAt: new Date().toISOString(),
          bytes: Buffer.byteLength(text),
          sha256: sha256(text),
          osmTimestamp: parsed.osm3s?.timestamp_osm_base ?? null,
          generator: parsed.generator ?? null,
          elements: parsed.elements.length,
        };
        await mkdir(options.cacheDir, { recursive: true });
        await writeAtomic(join(options.cacheDir, `${key}.json`), text);
        await writeAtomic(
          join(options.cacheDir, `${key}.meta.json`),
          JSON.stringify(meta, null, 2),
        );
        log(`  ok ${key}: ${meta.elements} elements, ${meta.bytes} bytes in ${elapsed} ms`);
        return { elements: [...parsed.elements], meta };
      } catch (error) {
        const message = (error as Error).message;
        failures.push(`${endpoint}: ${message}`);
        log(`  failed ${key} via ${endpoint}: ${message}`);
        if (attempt < attempts) await sleep(retryDelayMs * attempt);
      }
    }
  }
  throw new Error(
    `Overpass fetch failed for ${key}:\n${failures.map((failure) => `  - ${failure}`).join("\n")}`,
  );
}

/** Download (or read from cache) every OSM layer for the contract bbox. */
export async function fetchOsmLayers(options: FetchOptions): Promise<FetchSummary> {
  const log = options.log ?? (() => undefined);
  const bbox: Bbox = {
    south: GEOGRAPHIC_BOUNDS.south,
    west: GEOGRAPHIC_BOUNDS.west,
    north: GEOGRAPHIC_BOUNDS.north,
    east: GEOGRAPHIC_BOUNDS.east,
  };
  // Four-by-four sub-bboxes keep each Overpass request well below the public
  // mirrors' gateway timeouts; results are deduplicated by element id.
  const quadrants = splitBbox(bbox, 4, 4);
  const jobs: { group: QueryGroup; bbox: Bbox }[] = [];
  for (const quadrant of quadrants) {
    for (const group of ["roads", "buildings", "areas", "pois"] as const) {
      jobs.push({ group, bbox: quadrant });
    }
  }
  // Water ways are fetched once for the full bbox. Water relations are fetched
  // without member geometry because the Tagus estuary multipolygon has ~500
  // member ways and a geometry-expanded response exceeds public mirror limits;
  // its member ways are requested separately by id below.
  jobs.push({ group: "waterways", bbox }, { group: "waterrelations", bbox });

  const elements = new Map<string, OverpassElement>();
  const records: FetchRecord[] = [];
  const waterRelations: OverpassElement[] = [];
  let requests = 0;
  let bytes = 0;
  let osmTimestamp: string | null = null;

  const runJob = async (
    group: QueryGroup,
    jobBbox: Bbox,
    keyOverride?: string,
    queryOverride?: string,
  ): Promise<void> => {
    const key = keyOverride ?? queryCacheKey(group, jobBbox);
    const cached = options.refresh === true ? null : await readCached(options.cacheDir, key, log);
    let result: { elements: OverpassElement[]; meta: CachedMeta };
    let network = false;
    if (cached !== null) {
      result = cached;
    } else {
      const query = queryOverride ?? buildQuery(group, jobBbox);
      result = await requestOne(query, key, group, jobBbox, options, log);
      requests += 1;
      network = true;
    }
    for (const element of result.elements) {
      elements.set(elementKey(element), element);
      if (group === "waterrelations" && element.type === "relation") waterRelations.push(element);
    }
    bytes += result.meta.bytes;
    if (result.meta.osmTimestamp !== null) {
      if (osmTimestamp === null || result.meta.osmTimestamp > osmTimestamp)
        osmTimestamp = result.meta.osmTimestamp;
    }
    records.push({
      key,
      group,
      bbox: jobBbox,
      query: result.meta.query,
      endpoint: cached === null ? result.meta.endpoint : "cache",
      fetchedAt: result.meta.fetchedAt,
      bytes: result.meta.bytes,
      sha256: result.meta.sha256,
      osmTimestamp: result.meta.osmTimestamp,
      generator: result.meta.generator,
      elements: result.meta.elements,
      cached: cached !== null,
    });
    if (network) await sleep(options.jobDelayMs ?? 750);
  };

  const maxSplitDepth = options.maxSplitDepth ?? 3;
  const fetchJob = async (group: QueryGroup, jobBbox: Bbox, depth = 0): Promise<void> => {
    const key = queryCacheKey(group, jobBbox);
    const markerPath = join(options.cacheDir, `${key}.split.json`);
    if (options.refresh !== true && depth < maxSplitDepth && existsSync(markerPath)) {
      try {
        const children = JSON.parse(await readFile(markerPath, "utf8")) as Bbox[];
        log(`  using ${children.length} cached sub-tiles for ${key}`);
        for (const child of children) await fetchJob(group, child, depth + 1);
        return;
      } catch {
        // Corrupt marker: fall through and try the parent again.
      }
    }
    try {
      await runJob(group, jobBbox);
    } catch (error) {
      if (depth >= maxSplitDepth) throw error;
      const children = splitBbox(jobBbox, 2, 2);
      log(`  ${key} failed; splitting into ${children.length} sub-tiles`);
      await mkdir(options.cacheDir, { recursive: true });
      await writeAtomic(markerPath, JSON.stringify(children));
      for (const child of children) await fetchJob(group, child, depth + 1);
    }
  };

  for (const job of jobs) {
    await fetchJob(job.group, job.bbox);
  }
  const memberIds = [
    ...new Set(
      waterRelations.flatMap((relation) =>
        (relation.members ?? [])
          .filter((member) => member.type === "way")
          .map((member) => member.ref),
      ),
    ),
  ].sort((a, b) => a - b);
  const batchSize = 20;

  const fetchMemberBatch = async (ids: readonly number[], depth = 0): Promise<void> => {
    if (ids.length === 0) return;
    const first = ids[0] ?? 0;
    const last = ids[ids.length - 1] ?? 0;
    const key = `watermembers-${depth}-${first}-${last}-${ids.length}`;
    try {
      await runJob("watermembers", bbox, key, buildWayIdQuery(ids));
    } catch (error) {
      if (ids.length <= 1 || depth >= 5) throw error;
      const middle = Math.ceil(ids.length / 2);
      log(`  water member batch ${key} failed; splitting into ${middle} + ${ids.length - middle}`);
      await fetchMemberBatch(ids.slice(0, middle), depth + 1);
      await fetchMemberBatch(ids.slice(middle), depth + 1);
    }
  };

  for (let start = 0; start < memberIds.length; start += batchSize) {
    await fetchMemberBatch(memberIds.slice(start, start + batchSize));
  }

  log(`OSM total: ${elements.size} unique elements from ${records.length} cached layers`);
  return {
    elements: [...elements.values()],
    records,
    requests,
    bytes,
    osmTimestamp,
  };
}
