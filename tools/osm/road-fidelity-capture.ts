import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { GEOGRAPHIC_BOUNDS } from "../../src/contracts/coordinates";
import { parseOverpassResponse } from "./osm-types";

/**
 * Repeatable acquisition and provenance for the road-fidelity sidecar's
 * supplemental OSM layers.
 *
 * The normalized world and the cached roads layers are way-only. The
 * road-fidelity parser needs two extra OSM facts over the contract bbox:
 * tagged traffic-signal nodes and turn-restriction relations. This module
 * declares the endpoints, builds one bounded Overpass query, validates a real
 * JSON response (including its OSM base timestamp), and caches the unchanged
 * response plus a provenance record under `.cache/` (never in Git).
 *
 * It deliberately does not parse the extract into the sidecar: `road-fidelity.ts`
 * owns that, and this module only guarantees that the bytes it caches are a
 * complete, current, attributable Overpass response for the declared bbox.
 */

export const ROAD_FIDELITY_CAPTURE_SCHEMA = "lisboa.road-fidelity-capture/1";
export const ROAD_FIDELITY_CAPTURE_QUERY_VERSION = 1;
export const DEFAULT_CAPTURE_CACHE_DIR = ".cache/osm";
export const CAPTURE_FILE_BASENAME = "controls";
export const OSM_LICENSE = "ODbL-1.0";
export const OSM_ATTRIBUTION =
  "© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright";

export interface DeclaredEndpoint {
  readonly id: string;
  readonly url: string;
  readonly note: string;
}

/**
 * Only endpoints that actually serve the Lisbon capture are declared. The
 * Overpass deployment requires a descriptive User-Agent (HTTP 406 without one);
 * the companion host answered this bbox on 2026-12-22, while the main host can
 * queue or return 502 at capacity and the older maps mirrors intermittently
 * answer 504. See the guide for measured remote errors.
 */
export const DECLARED_ENDPOINTS: readonly DeclaredEndpoint[] = [
  {
    id: "ovp-dresel-systems",
    url: "https://ovp.dresel.systems/api/interpreter",
    note: "Europe extract (Geofabrik, updated nightly); served the 2026-12-22 Lisbon capture while the main cluster was at capacity.",
  },
  {
    id: "overpass-api-z",
    url: "https://z.overpass-api.de/api/interpreter",
    note: "Overpass API companion host; served the 2026-12-22 Lisbon capture in under a second when not saturated.",
  },
  {
    id: "overpass-api-de",
    url: "https://overpass-api.de/api/interpreter",
    note: "Main Overpass API host; requires a descriptive User-Agent and may return 502 at capacity.",
  },
  {
    id: "maps-vk-com",
    url: "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    note: "Mirror operated alongside maps.mail.ru; same database, may return nginx 504.",
  },
  {
    id: "maps-mail-ru",
    url: "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    note: "Legacy mirror that served the 2026-12-10 Lisbon captures; may return nginx 504.",
  },
];

export interface CaptureBbox {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

export interface CaptureElementCounts {
  readonly total: number;
  readonly nodes: number;
  readonly relations: number;
  readonly signals: number;
  readonly restrictions: number;
  readonly restrictionsWithFrom: number;
  readonly restrictionsWithTo: number;
  readonly restrictionsWithViaNode: number;
  readonly restrictionsWithViaWay: number;
  readonly restrictionsWithoutFrom: number;
  readonly restrictionsWithoutTo: number;
  readonly restrictionsWithoutVia: number;
  readonly conditionalRestrictions: number;
  readonly implicitRestrictions: number;
  readonly exceptRestrictions: number;
  readonly unexpectedMembers: number;
  readonly unknownRestrictionKinds: number;
}

export interface CaptureResponseStats {
  readonly version: number;
  readonly generator: string;
  readonly osmTimestampBase: string;
  readonly copyright: string | null;
  readonly counts: CaptureElementCounts;
}

export interface CaptureValidationOptions {
  /** Human-readable response source used in error messages. */
  readonly source: string;
  readonly bbox?: CaptureBbox;
  readonly now?: Date;
  /** Refuse a response with fewer signals than this (default 1). */
  readonly minSignals?: number;
  /** Refuse a response with fewer restriction relations than this (default 1). */
  readonly minRestrictions?: number;
  /** Node coordinate slack in degrees; Overpass bbox selection is by coordinate. */
  readonly coordinateToleranceDegrees?: number;
  /** Reject an OSM base timestamp further in the future than this (default 5 min). */
  readonly maxClockSkewMs?: number;
}

export interface CaptureRecord {
  readonly schema: typeof ROAD_FIDELITY_CAPTURE_SCHEMA;
  readonly cacheKey: typeof CAPTURE_FILE_BASENAME;
  readonly queryVersion: number;
  /** When this cache entry was written (not the OSM snapshot time). */
  readonly capturedAt: string;
  /** Whether the bytes came from a declared endpoint or an imported file. */
  readonly origin: "network" | "import";
  readonly endpoint: DeclaredEndpoint | null;
  readonly importedFrom?: string;
  readonly query: string;
  readonly bbox: CaptureBbox;
  readonly response: {
    readonly bytes: number;
    readonly sha256: string;
    readonly version: number;
    readonly generator: string;
    readonly osmTimestampBase: string;
    readonly copyright: string | null;
  };
  readonly elements: CaptureElementCounts;
  /** Source-data and scope gaps that this capture cannot close. */
  readonly gaps: readonly string[];
  readonly attribution: string;
  readonly license: string;
}

export interface LoadedCapture {
  readonly record: CaptureRecord;
  readonly text: string;
  readonly stats: CaptureResponseStats;
  /** Age of the OSM snapshot at load time, in hours. */
  readonly ageHours: number;
  /** True when `maxAgeHours` was supplied and the snapshot is older. */
  readonly stale: boolean;
}

export interface CaptureOptions {
  readonly cacheDir?: string;
  readonly repoRoot?: string;
  readonly bbox?: CaptureBbox;
  readonly refresh?: boolean;
  readonly offline?: boolean;
  readonly maxAgeHours?: number;
  readonly endpoints?: readonly DeclaredEndpoint[];
  readonly importPath?: string;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly log?: (message: string) => void;
  readonly attemptsPerEndpoint?: number;
  readonly retryDelayMs?: number;
  readonly requestTimeoutMs?: number;
  readonly minSignals?: number;
  readonly minRestrictions?: number;
}

export interface CaptureResult {
  readonly record: CaptureRecord;
  readonly text: string;
  readonly origin: "cache" | "network" | "import";
  readonly reused: boolean;
  readonly stale: boolean;
  readonly requests: number;
  readonly bytes: number;
  readonly elapsedMs: number;
  readonly dataPath: string;
  readonly metaPath: string;
}

export interface CaptureCliOptions {
  readonly cacheDir: string;
  readonly refresh: boolean;
  readonly offline: boolean;
  readonly maxAgeHours?: number;
  readonly endpoints: readonly DeclaredEndpoint[];
  readonly importPath?: string;
  readonly dryRun: boolean;
  readonly quiet: boolean;
  readonly json: boolean;
  readonly help: boolean;
}

const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

export function contractBbox(): CaptureBbox {
  return {
    south: GEOGRAPHIC_BOUNDS.south,
    west: GEOGRAPHIC_BOUNDS.west,
    north: GEOGRAPHIC_BOUNDS.north,
    east: GEOGRAPHIC_BOUNDS.east,
  };
}

/** Exact bounded query; one request covers both supplemental layers. */
export function buildCaptureQuery(bbox: CaptureBbox = contractBbox()): string {
  const area = `(${bbox.south},${bbox.west},${bbox.north},${bbox.east})`;
  return [
    "[out:json][timeout:300];",
    "(",
    `  node["highway"="traffic_signals"]${area};`,
    `  relation["type"="restriction"]${area};`,
    ");",
    "out body;",
  ].join("\n");
}

export function capturePaths(cacheDir: string): { dataPath: string; metaPath: string } {
  const base = join(cacheDir, "supplemental");
  return {
    dataPath: join(base, `${CAPTURE_FILE_BASENAME}.json`),
    metaPath: join(base, `${CAPTURE_FILE_BASENAME}.meta.json`),
  };
}

export function resolveCaptureEndpoints(ids: readonly string[]): readonly DeclaredEndpoint[] {
  if (ids.length === 0) return DECLARED_ENDPOINTS;
  const selected: DeclaredEndpoint[] = [];
  for (const id of ids) {
    const endpoint = DECLARED_ENDPOINTS.find((candidate) => candidate.id === id);
    if (endpoint === undefined) {
      throw new Error(
        `unknown endpoint '${id}'; declared endpoints: ${DECLARED_ENDPOINTS.map((item) => item.id).join(", ")}`,
      );
    }
    if (!selected.some((item) => item.id === endpoint.id)) selected.push(endpoint);
  }
  return selected;
}

/**
 * Keep generated captures out of the source tree: outside the repository is
 * allowed; inside it only `.cache/**` is. This is deliberately stricter than
 * relying on the current `.gitignore` alone.
 */
export function assertGeneratedPathOutsideGit(repoRoot: string, target: string): void {
  const root = resolve(repoRoot);
  const absolute = resolve(target);
  const relation = relative(root, absolute);
  const outside = relation === ".." || relation.startsWith(`..${sep}`) || isAbsolute(relation);
  if (outside) return;
  if (relation === "" || relation === ".") {
    throw new Error(`generated capture path must not be the repository root: ${target}`);
  }
  const first = relation.split(sep)[0];
  if (first !== ".cache") {
    throw new Error(
      `generated captures must be written under .cache/ or outside the repository; got ${target}`,
    );
  }
}

function parseOsmTimestamp(value: unknown): number | null {
  if (typeof value !== "string" || !ISO_UTC_PATTERN.test(value)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function insideBbox(
  latitude: number,
  longitude: number,
  bbox: CaptureBbox,
  tolerance: number,
): boolean {
  return (
    latitude >= bbox.south - tolerance &&
    latitude <= bbox.north + tolerance &&
    longitude >= bbox.west - tolerance &&
    longitude <= bbox.east + tolerance
  );
}

function readRestrictionValue(tags: Readonly<Record<string, string>>): string | undefined {
  if (tags.restriction !== undefined) return tags.restriction;
  const key = Object.keys(tags).find(
    (candidate) => candidate.startsWith("restriction:") && candidate !== "restriction:conditional",
  );
  return key === undefined ? undefined : tags[key];
}

/**
 * Validate a real Overpass JSON body for the bounded capture. Rejects HTML/XML
 * error pages, Overpass remarks, missing or future OSM timestamps, nodes
 * outside the declared bbox, query drift (way elements), duplicates and
 * silently empty extracts, so a degraded response can never replace a good
 * cache entry.
 */
export function validateCaptureResponse(
  text: string,
  options: CaptureValidationOptions,
): CaptureResponseStats {
  const source = options.source;
  const response = parseOverpassResponse(text, source);
  if (typeof response.version !== "number" || !Number.isFinite(response.version)) {
    throw new Error(`${source}: response has no numeric version`);
  }
  if (typeof response.generator !== "string" || response.generator.trim() === "") {
    throw new Error(`${source}: response has no generator string`);
  }

  const timestampRaw = response.osm3s?.timestamp_osm_base;
  const timestampMs = parseOsmTimestamp(timestampRaw);
  if (timestampMs === null || typeof timestampRaw !== "string") {
    throw new Error(
      `${source}: osm3s.timestamp_osm_base is missing or not ISO-8601 UTC (got ${JSON.stringify(timestampRaw)})`,
    );
  }
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) throw new Error(`${source}: validation clock is invalid`);
  const skew = options.maxClockSkewMs ?? 5 * 60 * 1000;
  if (timestampMs > nowMs + skew) {
    throw new Error(
      `${source}: OSM base ${timestampRaw} is in the future relative to ${now.toISOString()}`,
    );
  }

  const bbox = options.bbox ?? contractBbox();
  const tolerance = options.coordinateToleranceDegrees ?? 1e-9;
  const seen = new Set<string>();
  let nodes = 0;
  let relations = 0;
  let signals = 0;
  let restrictions = 0;
  let restrictionsWithFrom = 0;
  let restrictionsWithTo = 0;
  let restrictionsWithViaNode = 0;
  let restrictionsWithViaWay = 0;
  let restrictionsWithoutFrom = 0;
  let restrictionsWithoutTo = 0;
  let restrictionsWithoutVia = 0;
  let conditionalRestrictions = 0;
  let implicitRestrictions = 0;
  let exceptRestrictions = 0;
  let unexpectedMembers = 0;
  let unknownRestrictionKinds = 0;

  for (const element of response.elements) {
    const key = `${element.type}/${element.id}`;
    if (seen.has(key)) throw new Error(`${source}: duplicate element ${key}`);
    seen.add(key);

    const type = (element as { type: string }).type;
    if (type === "node") {
      nodes += 1;
      if (
        typeof element.lat !== "number" ||
        typeof element.lon !== "number" ||
        !Number.isFinite(element.lat) ||
        !Number.isFinite(element.lon)
      ) {
        throw new Error(`${source}: node/${element.id} has no finite latitude/longitude`);
      }
      if (!insideBbox(element.lat, element.lon, bbox, tolerance)) {
        throw new Error(
          `${source}: node/${element.id} at ${element.lat},${element.lon} is outside the declared bbox`,
        );
      }
      if (element.tags?.highway !== "traffic_signals") {
        throw new Error(
          `${source}: node/${element.id} is not tagged highway=traffic_signals (query drift)`,
        );
      }
      signals += 1;
      continue;
    }

    if (type === "relation") {
      relations += 1;
      const tags = element.tags ?? {};
      if (tags.type !== "restriction") {
        throw new Error(`${source}: relation/${element.id} is not tagged type=restriction`);
      }
      if (!Array.isArray(element.members)) {
        throw new Error(`${source}: relation/${element.id} has no members array`);
      }
      restrictions += 1;
      let hasFrom = false;
      let hasTo = false;
      let hasViaNode = false;
      let hasViaWay = false;
      for (const member of element.members) {
        if (member.role === "from" && member.type === "way") hasFrom = true;
        else if (member.role === "to" && member.type === "way") hasTo = true;
        else if (member.role === "via" && member.type === "node") hasViaNode = true;
        else if (member.role === "via" && member.type === "way") hasViaWay = true;
        else unexpectedMembers += 1;
      }
      if (hasFrom) restrictionsWithFrom += 1;
      else restrictionsWithoutFrom += 1;
      if (hasTo) restrictionsWithTo += 1;
      else restrictionsWithoutTo += 1;
      if (hasViaNode) restrictionsWithViaNode += 1;
      if (hasViaWay) restrictionsWithViaWay += 1;
      if (!hasViaNode && !hasViaWay) restrictionsWithoutVia += 1;
      if (tags["restriction:conditional"] !== undefined) conditionalRestrictions += 1;
      if (tags.implicit === "yes") implicitRestrictions += 1;
      if (tags.except !== undefined) exceptRestrictions += 1;
      const restriction = readRestrictionValue(tags);
      if (
        restriction !== undefined &&
        !restriction.startsWith("no_") &&
        !restriction.startsWith("only_")
      ) {
        unknownRestrictionKinds += 1;
      }
      continue;
    }

    if (type === "way") {
      throw new Error(
        `${source}: unexpected way/${element.id}; the bounded capture returns nodes and relations only`,
      );
    }
    throw new Error(`${source}: unexpected element type '${type}'`);
  }

  const minSignals = options.minSignals ?? 1;
  const minRestrictions = options.minRestrictions ?? 1;
  if (signals < minSignals) {
    throw new Error(
      `${source}: degraded capture: ${signals} traffic-signal node(s), expected at least ${minSignals}; refusing to cache`,
    );
  }
  if (restrictions < minRestrictions) {
    throw new Error(
      `${source}: degraded capture: ${restrictions} turn-restriction relation(s), expected at least ${minRestrictions}; refusing to cache`,
    );
  }

  return {
    version: response.version,
    generator: response.generator,
    osmTimestampBase: timestampRaw,
    copyright: typeof response.osm3s?.copyright === "string" ? response.osm3s.copyright : null,
    counts: {
      total: response.elements.length,
      nodes,
      relations,
      signals,
      restrictions,
      restrictionsWithFrom,
      restrictionsWithTo,
      restrictionsWithViaNode,
      restrictionsWithViaWay,
      restrictionsWithoutFrom,
      restrictionsWithoutTo,
      restrictionsWithoutVia,
      conditionalRestrictions,
      implicitRestrictions,
      exceptRestrictions,
      unexpectedMembers,
      unknownRestrictionKinds,
    },
  };
}

/** Scope and source-data gaps that the capture itself cannot close. */
export function captureGapNotes(counts: CaptureElementCounts): readonly string[] {
  const gaps: string[] = [
    "The roads cache layers remain way-only (`out body geom`); this capture supplies traffic-signal nodes and turn-restriction relations only.",
    "Referenced from/to/via ways are not fetched here; resolution against the roads cache is reported by `road-fidelity.ts`.",
    "Signal nodes are not assigned to controlled edges or signal phases; that belongs to the W04 road graph.",
    "Bounded to the contract bbox with no recursion; features outside it are not requested.",
    "The roads cache snapshot may predate this capture; compare `osmTimestampBase` values before resolving restriction ways.",
  ];
  if (counts.restrictionsWithoutFrom > 0) {
    gaps.push(
      `${counts.restrictionsWithoutFrom} restriction relation(s) have no \`from\` way member (source data quality; kept, not repaired).`,
    );
  }
  if (counts.restrictionsWithoutTo > 0) {
    gaps.push(
      `${counts.restrictionsWithoutTo} restriction relation(s) have no \`to\` way member (source data quality; kept, not repaired).`,
    );
  }
  if (counts.restrictionsWithoutVia > 0) {
    gaps.push(
      `${counts.restrictionsWithoutVia} restriction relation(s) have no \`via\` node or way member (source data quality; kept, not repaired).`,
    );
  }
  if (counts.conditionalRestrictions > 0) {
    gaps.push(
      `${counts.conditionalRestrictions} restriction relation(s) carry \`restriction:conditional\`; time-dependent legality is not evaluated here.`,
    );
  }
  if (counts.exceptRestrictions > 0) {
    gaps.push(
      `${counts.exceptRestrictions} restriction relation(s) carry \`except\` vehicle classes; class-specific legality is not applied here.`,
    );
  }
  if (counts.unexpectedMembers > 0) {
    gaps.push(
      `${counts.unexpectedMembers} restriction member(s) have a role or type outside from/to/via; they are preserved but not interpreted.`,
    );
  }
  if (counts.unknownRestrictionKinds > 0) {
    gaps.push(
      `${counts.unknownRestrictionKinds} restriction value(s) are neither \`no_*\` nor \`only_*\`; their semantics are unknown.`,
    );
  }
  return gaps;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function sameBbox(a: CaptureBbox, b: CaptureBbox): boolean {
  return a.south === b.south && a.west === b.west && a.north === b.north && a.east === b.east;
}

function sameCounts(a: CaptureElementCounts, b: CaptureElementCounts): boolean {
  for (const key of Object.keys(a) as (keyof CaptureElementCounts)[]) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

async function writeAtomic(path: string, data: string): Promise<void> {
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random()
    .toString(16)
    .slice(2)}`;
  await writeFile(temporary, data);
  await rename(temporary, path);
}

async function writeCapture(
  paths: { dataPath: string; metaPath: string },
  text: string,
  record: CaptureRecord,
): Promise<void> {
  await mkdir(dirname(paths.dataPath), { recursive: true });
  // Data first, metadata last: an interrupted write leaves a checksum mismatch
  // that the loader rejects instead of a plausible but stale provenance record.
  await writeAtomic(paths.dataPath, text);
  await writeAtomic(paths.metaPath, `${JSON.stringify(record, null, 2)}\n`);
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readCachedRecord(text: string): CaptureRecord {
  const parsed: unknown = JSON.parse(text);
  if (!isRecordObject(parsed)) throw new Error("metadata is not a JSON object");
  if (parsed.schema !== ROAD_FIDELITY_CAPTURE_SCHEMA) {
    throw new Error(`metadata schema is not ${ROAD_FIDELITY_CAPTURE_SCHEMA}`);
  }
  if (parsed.cacheKey !== CAPTURE_FILE_BASENAME) throw new Error("metadata cacheKey mismatch");
  if (parsed.queryVersion !== ROAD_FIDELITY_CAPTURE_QUERY_VERSION) {
    throw new Error(`metadata queryVersion is not ${ROAD_FIDELITY_CAPTURE_QUERY_VERSION}`);
  }
  if (typeof parsed.query !== "string") throw new Error("metadata query is missing");
  if (!isRecordObject(parsed.bbox)) throw new Error("metadata bbox is missing");
  if (!isRecordObject(parsed.response)) throw new Error("metadata response is missing");
  if (typeof parsed.response.sha256 !== "string") throw new Error("metadata sha256 is missing");
  if (typeof parsed.response.bytes !== "number") throw new Error("metadata bytes is missing");
  if (typeof parsed.response.osmTimestampBase !== "string") {
    throw new Error("metadata OSM base timestamp is missing");
  }
  if (!isRecordObject(parsed.elements)) throw new Error("metadata element counts are missing");
  return parsed as unknown as CaptureRecord;
}

/**
 * Load and fully re-validate a cached capture. The body is re-parsed and
 * re-hashed on every load, so editing or truncating the JSON cannot pass as a
 * valid cache.
 */
export async function loadCachedCapture(
  cacheDir: string,
  options: {
    readonly bbox?: CaptureBbox;
    readonly now?: Date;
    readonly maxAgeHours?: number;
  } = {},
): Promise<LoadedCapture | null> {
  const paths = capturePaths(cacheDir);
  if (!existsSync(paths.dataPath) || !existsSync(paths.metaPath)) return null;
  const [text, metaText] = await Promise.all([
    readFile(paths.dataPath, "utf8"),
    readFile(paths.metaPath, "utf8"),
  ]);
  const record = readCachedRecord(metaText);
  const bbox = options.bbox ?? contractBbox();
  if (!sameBbox(record.bbox, bbox)) {
    throw new Error("cached capture bbox does not match the declared contract bbox");
  }
  const expectedQuery = buildCaptureQuery(bbox);
  if (record.query !== expectedQuery) {
    throw new Error("cached capture query does not match the current bounded query");
  }
  const now = options.now ?? new Date();
  const stats = validateCaptureResponse(text, { source: `${paths.dataPath} (cache)`, bbox, now });
  const bytes = Buffer.byteLength(text);
  const digest = sha256(text);
  if (digest !== record.response.sha256) {
    throw new Error(
      `cached capture checksum mismatch (metadata ${record.response.sha256}, file ${digest})`,
    );
  }
  if (bytes !== record.response.bytes) {
    throw new Error(
      `cached capture byte count mismatch (metadata ${record.response.bytes}, file ${bytes})`,
    );
  }
  if (record.response.osmTimestampBase !== stats.osmTimestampBase) {
    throw new Error("cached capture OSM base timestamp does not match its body");
  }
  if (!sameCounts(record.elements, stats.counts)) {
    throw new Error("cached capture element counts do not match its body");
  }
  const ageHours = (now.getTime() - Date.parse(stats.osmTimestampBase)) / 3_600_000;
  const stale = options.maxAgeHours !== undefined && ageHours > options.maxAgeHours;
  return { record, text, stats, ageHours, stale };
}

function buildRecord(options: {
  readonly text: string;
  readonly stats: CaptureResponseStats;
  readonly origin: "network" | "import";
  readonly endpoint: DeclaredEndpoint | null;
  readonly importedFrom?: string;
  readonly query: string;
  readonly bbox: CaptureBbox;
  readonly capturedAt: string;
}): CaptureRecord {
  return {
    schema: ROAD_FIDELITY_CAPTURE_SCHEMA,
    cacheKey: CAPTURE_FILE_BASENAME,
    queryVersion: ROAD_FIDELITY_CAPTURE_QUERY_VERSION,
    capturedAt: options.capturedAt,
    origin: options.origin,
    endpoint: options.endpoint,
    ...(options.importedFrom !== undefined ? { importedFrom: options.importedFrom } : {}),
    query: options.query,
    bbox: options.bbox,
    response: {
      bytes: Buffer.byteLength(options.text),
      sha256: sha256(options.text),
      version: options.stats.version,
      generator: options.stats.generator,
      osmTimestampBase: options.stats.osmTimestampBase,
      copyright: options.stats.copyright,
    },
    elements: options.stats.counts,
    gaps: captureGapNotes(options.stats.counts),
    attribution: OSM_ATTRIBUTION,
    license: OSM_LICENSE,
  };
}

interface FetchOutcome {
  readonly text: string;
  readonly endpoint: DeclaredEndpoint;
  readonly stats: CaptureResponseStats;
  readonly requests: number;
}

async function requestCapture(
  query: string,
  endpoints: readonly DeclaredEndpoint[],
  bbox: CaptureBbox,
  options: CaptureOptions,
  now: () => Date,
): Promise<FetchOutcome> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const attempts = options.attemptsPerEndpoint ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 5_000;
  const timeoutMs = options.requestTimeoutMs ?? 330_000;
  const sleep =
    options.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolvePromise) => {
        setTimeout(resolvePromise, milliseconds);
      }));
  const failures: string[] = [];
  let requests = 0;

  for (const endpoint of endpoints) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      requests += 1;
      try {
        const response = await fetchImpl(endpoint.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent":
              "LISBOA-road-fidelity-capture/1.0 (local single-operator build; OSM ODbL)",
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await response.text();
        if (!response.ok) {
          failures.push(
            `${endpoint.id}: HTTP ${response.status} ${text.slice(0, 160).replace(/\s+/gu, " ")}`,
          );
        } else {
          try {
            const stats = validateCaptureResponse(text, {
              source: endpoint.url,
              bbox,
              now: now(),
              ...(options.minSignals !== undefined ? { minSignals: options.minSignals } : {}),
              ...(options.minRestrictions !== undefined
                ? { minRestrictions: options.minRestrictions }
                : {}),
            });
            return { text, endpoint, stats, requests };
          } catch (error) {
            failures.push(`${endpoint.id}: invalid response: ${(error as Error).message}`);
          }
        }
      } catch (error) {
        failures.push(`${endpoint.id}: ${(error as Error).message}`);
      }
      if (attempt < attempts) await sleep(retryDelayMs * attempt);
    }
  }

  throw new Error(
    `Overpass capture failed for ${CAPTURE_FILE_BASENAME} after ${requests} request(s):\n` +
      failures.map((failure) => `  - ${failure}`).join("\n"),
  );
}

/**
 * Reuse a valid cache by default, fetch from a declared endpoint when there is
 * none (or when `refresh`/`maxAgeHours` asks for a newer snapshot), and never
 * replace a good cache with an invalid or partial response.
 */
export async function captureRoadControls(options: CaptureOptions = {}): Promise<CaptureResult> {
  const started = Date.now();
  const now = options.now ?? (() => new Date());
  const log = options.log ?? (() => undefined);
  const cacheDir = options.cacheDir ?? DEFAULT_CAPTURE_CACHE_DIR;
  const bbox = options.bbox ?? contractBbox();
  const query = buildCaptureQuery(bbox);
  const paths = capturePaths(cacheDir);
  assertGeneratedPathOutsideGit(options.repoRoot ?? process.cwd(), paths.dataPath);

  if (options.importPath !== undefined) {
    if (options.offline) throw new Error("--offline cannot be combined with --import");
    if (options.refresh) throw new Error("--refresh cannot be combined with --import");
    const text = await readFile(options.importPath, "utf8");
    const stats = validateCaptureResponse(text, {
      source: `import ${options.importPath}`,
      bbox,
      now: now(),
      ...(options.minSignals !== undefined ? { minSignals: options.minSignals } : {}),
      ...(options.minRestrictions !== undefined
        ? { minRestrictions: options.minRestrictions }
        : {}),
    });
    const record = buildRecord({
      text,
      stats,
      origin: "import",
      endpoint: null,
      importedFrom: options.importPath,
      query,
      bbox,
      capturedAt: now().toISOString(),
    });
    await writeCapture(paths, text, record);
    return {
      record,
      text,
      origin: "import",
      reused: false,
      stale: false,
      requests: 0,
      bytes: record.response.bytes,
      elapsedMs: Date.now() - started,
      ...paths,
    };
  }

  if (options.refresh === true && options.offline === true) {
    throw new Error("--refresh cannot be combined with --offline");
  }

  let cached: LoadedCapture | null = null;
  let cacheProblem: string | undefined;
  try {
    cached = await loadCachedCapture(cacheDir, {
      bbox,
      now: now(),
      ...(options.maxAgeHours !== undefined ? { maxAgeHours: options.maxAgeHours } : {}),
    });
    if (cached !== null) {
      log(
        `cache hit ${paths.dataPath}: ${cached.record.response.bytes} bytes, OSM base ${cached.record.response.osmTimestampBase}`,
      );
    }
  } catch (error) {
    cacheProblem = (error as Error).message;
    log(`cached capture is unusable: ${cacheProblem}`);
  }

  if (options.offline === true) {
    if (cacheProblem !== undefined) {
      throw new Error(`offline: cached capture is unusable: ${cacheProblem}`);
    }
    if (cached === null) {
      throw new Error(`offline: no valid cached capture at ${paths.dataPath}`);
    }
    if (cached.stale) {
      log(
        `offline: reusing stale capture (OSM base ${cached.record.response.osmTimestampBase}, ${cached.ageHours.toFixed(2)} h old)`,
      );
    }
    return {
      record: cached.record,
      text: cached.text,
      origin: "cache",
      reused: true,
      stale: cached.stale,
      requests: 0,
      bytes: cached.record.response.bytes,
      elapsedMs: Date.now() - started,
      ...paths,
    };
  }

  if (cached !== null && options.refresh !== true && !cached.stale) {
    return {
      record: cached.record,
      text: cached.text,
      origin: "cache",
      reused: true,
      stale: false,
      requests: 0,
      bytes: cached.record.response.bytes,
      elapsedMs: Date.now() - started,
      ...paths,
    };
  }

  const endpoints = options.endpoints ?? DECLARED_ENDPOINTS;
  log(
    `fetching ${CAPTURE_FILE_BASENAME} from ${endpoints.map((endpoint) => endpoint.id).join(", ")}`,
  );
  let outcome: FetchOutcome;
  try {
    outcome = await requestCapture(query, endpoints, bbox, options, now);
  } catch (error) {
    if (cached !== null && options.refresh !== true) {
      log(`warning: ${(error as Error).message}`);
      log(`reusing cached capture from ${cached.record.capturedAt}`);
      return {
        record: cached.record,
        text: cached.text,
        origin: "cache",
        reused: true,
        stale: true,
        requests: 0,
        bytes: cached.record.response.bytes,
        elapsedMs: Date.now() - started,
        ...paths,
      };
    }
    throw error;
  }

  const record = buildRecord({
    text: outcome.text,
    stats: outcome.stats,
    origin: "network",
    endpoint: outcome.endpoint,
    query,
    bbox,
    capturedAt: now().toISOString(),
  });
  await writeCapture(paths, outcome.text, record);
  return {
    record,
    text: outcome.text,
    origin: "network",
    reused: false,
    stale: false,
    requests: outcome.requests,
    bytes: record.response.bytes,
    elapsedMs: Date.now() - started,
    ...paths,
  };
}

export const CAPTURE_USAGE = `Usage: node tools/osm/road-fidelity-capture-cli.mjs [options]

Capture the bounded traffic-signal and turn-restriction extract over the
contract bbox, validate it, and cache it with provenance outside Git.

Options:
  --cache <dir>         Cache root (default: ${DEFAULT_CAPTURE_CACHE_DIR}); output is
                        <dir>/supplemental/${CAPTURE_FILE_BASENAME}.json plus .meta.json
  --import <file>       Validate and cache an existing Overpass JSON response
                        instead of making a network request
  --refresh             Fetch even when a valid cache exists
  --offline             Never use the network; require a valid cached capture
  --max-age-hours <n>   Treat a cached capture older than n hours as stale
  --endpoint <id>       Declared endpoint id to try; repeatable
  --dry-run             Print the plan; no network, no writes
  --json                Print the provenance record as JSON
  --quiet               One summary line
  --help                Show this help

Declared endpoints:
${DECLARED_ENDPOINTS.map((endpoint) => `  ${endpoint.id.padEnd(16)}${endpoint.url}\n${" ".repeat(18)}${endpoint.note}`).join("\n")}
`;

export function parseCaptureArgs(argv: readonly string[]): CaptureCliOptions {
  let cacheDir = DEFAULT_CAPTURE_CACHE_DIR;
  let refresh = false;
  let offline = false;
  let maxAgeHours: number | undefined;
  const endpointIds: string[] = [];
  let importPath: string | undefined;
  let dryRun = false;
  let quiet = false;
  let json = false;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      help = true;
    } else if (argument === "--refresh") {
      refresh = true;
    } else if (argument === "--offline") {
      offline = true;
    } else if (argument === "--dry-run") {
      dryRun = true;
    } else if (argument === "--quiet") {
      quiet = true;
    } else if (argument === "--json") {
      json = true;
    } else if (argument === "--cache") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--cache needs a directory");
      cacheDir = value;
      index += 1;
    } else if (argument === "--import") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--import needs a file");
      importPath = value;
      index += 1;
    } else if (argument === "--endpoint") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--endpoint needs a declared endpoint id");
      endpointIds.push(value);
      index += 1;
    } else if (argument === "--max-age-hours") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--max-age-hours needs a number");
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`--max-age-hours must be a positive number, got '${value}'`);
      }
      maxAgeHours = parsed;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${argument}`);
    }
  }

  if (refresh && offline) throw new Error("--refresh cannot be combined with --offline");
  if (importPath !== undefined && (refresh || offline)) {
    throw new Error("--import cannot be combined with --refresh or --offline");
  }

  return {
    cacheDir,
    refresh,
    offline,
    ...(maxAgeHours !== undefined ? { maxAgeHours } : {}),
    endpoints: resolveCaptureEndpoints(endpointIds),
    ...(importPath !== undefined ? { importPath } : {}),
    dryRun,
    quiet,
    json,
    help,
  };
}

export function formatCaptureResult(result: CaptureResult): string {
  const { record } = result;
  const lines: string[] = [];
  lines.push(
    `Road-fidelity capture (${result.origin}${result.reused ? ", reused" : ""}${result.stale ? ", stale" : ""})`,
  );
  lines.push(`Data: ${result.dataPath}`);
  lines.push(`Meta: ${result.metaPath}`);
  lines.push(`Bytes: ${record.response.bytes.toLocaleString("en-GB")}`);
  lines.push(`SHA-256: ${record.response.sha256}`);
  lines.push(`OSM base: ${record.response.osmTimestampBase}`);
  lines.push(`Generator: ${record.response.generator}`);
  lines.push(
    `Endpoint: ${
      record.endpoint === null
        ? `(imported ${record.importedFrom ?? "file"})`
        : `${record.endpoint.id} ${record.endpoint.url}`
    }`,
  );
  lines.push(`Query: ${record.query.replace(/\n/gu, " ")}`);
  lines.push(
    `Elements: ${record.elements.total.toLocaleString("en-GB")} total ` +
      `(${record.elements.nodes.toLocaleString("en-GB")} nodes, ` +
      `${record.elements.relations.toLocaleString("en-GB")} relations); ` +
      `${record.elements.signals.toLocaleString("en-GB")} signals, ` +
      `${record.elements.restrictions.toLocaleString("en-GB")} restrictions`,
  );
  lines.push("Source gaps:");
  for (const gap of record.gaps) lines.push(`  - ${gap}`);
  lines.push(
    `Elapsed: ${result.elapsedMs} ms; network requests: ${result.requests}` +
      (record.origin === "import" ? "; origin: imported file" : ""),
  );
  lines.push(`Attribution: ${record.attribution}`);
  return lines.join("\n");
}

export function formatCaptureSummary(result: CaptureResult): string {
  const { record } = result;
  return (
    `${result.origin}${result.reused ? " (reused)" : ""}${result.stale ? " (stale)" : ""}: ` +
    `${record.response.bytes} bytes, ${record.elements.signals} signals, ` +
    `${record.elements.restrictions} restrictions, sha256 ${record.response.sha256} ` +
    `-> ${result.dataPath}`
  );
}
