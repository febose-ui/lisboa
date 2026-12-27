import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  DECLARED_ENDPOINTS,
  ROAD_FIDELITY_CAPTURE_SCHEMA,
  assertGeneratedPathOutsideGit,
  buildCaptureQuery,
  captureGapNotes,
  capturePaths,
  captureRoadControls,
  formatCaptureResult,
  formatCaptureSummary,
  loadCachedCapture,
  parseCaptureArgs,
  resolveCaptureEndpoints,
  validateCaptureResponse,
  type CaptureOptions,
} from "./road-fidelity-capture";

const NOW = new Date("2026-12-10T21:00:00Z");
const LATER = new Date("2026-12-12T21:00:00Z");

interface FixtureNode {
  readonly id: number;
  readonly lat: number;
  readonly lon: number;
  readonly tags?: Readonly<Record<string, string>>;
}

interface FixtureMember {
  readonly type: "node" | "way" | "relation";
  readonly ref: number;
  readonly role?: string;
}

interface FixtureRelation {
  readonly id: number;
  readonly tags?: Readonly<Record<string, string>>;
  readonly members?: readonly FixtureMember[];
}

const DEFAULT_NODES: readonly FixtureNode[] = [
  { id: 1001, lat: 38.71, lon: -9.14, tags: { highway: "traffic_signals" } },
  {
    id: 1002,
    lat: 38.72,
    lon: -9.15,
    tags: { highway: "traffic_signals", crossing: "traffic_signals" },
  },
];

const DEFAULT_RELATIONS: readonly FixtureRelation[] = [
  {
    id: 900,
    tags: { type: "restriction", restriction: "no_left_turn" },
    members: [
      { type: "way", ref: 501, role: "from" },
      { type: "way", ref: 502, role: "to" },
      { type: "node", ref: 1001, role: "via" },
    ],
  },
];

function captureBody(
  overrides: {
    readonly timestamp?: string | null;
    readonly generator?: string | null;
    readonly version?: number | string;
    readonly osm3s?: boolean;
    readonly nodes?: readonly FixtureNode[];
    readonly relations?: readonly FixtureRelation[];
    readonly extraElements?: readonly unknown[];
  } = {},
): string {
  const timestamp =
    overrides.timestamp === undefined ? "2026-12-10T20:49:23Z" : overrides.timestamp;
  const osm3s =
    overrides.osm3s === false
      ? undefined
      : {
          ...(timestamp !== null ? { timestamp_osm_base: timestamp } : {}),
          copyright:
            "The data included in this document is from www.openstreetmap.org. The data is made available under ODbL.",
        };
  return JSON.stringify(
    {
      version: overrides.version ?? 0.6,
      generator:
        overrides.generator === undefined ? "Overpass API 0.7.62.4 test" : overrides.generator,
      ...(osm3s !== undefined ? { osm3s } : {}),
      elements: [
        ...(overrides.nodes ?? DEFAULT_NODES).map((node) => ({ type: "node", ...node })),
        ...(overrides.relations ?? DEFAULT_RELATIONS).map((relation) => ({
          type: "relation",
          ...relation,
        })),
        ...(overrides.extraElements ?? []),
      ],
    },
    null,
    1,
  );
}

function validate(text: string, now: Date = NOW) {
  return validateCaptureResponse(text, { source: "test", now });
}

type FetchHandler = (url: string, body: string) => Response | Promise<Response>;

function fakeFetch(handler: FetchHandler): {
  impl: typeof fetch;
  calls: { url: string; body: string }[];
} {
  const calls: { url: string; body: string }[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const rawBody = init?.body;
    const bodyText = typeof rawBody === "string" ? rawBody : "";
    calls.push({ url, body: bodyText });
    return handler(url, bodyText);
  }) as typeof fetch;
  return { impl, calls };
}

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "lisboa-capture-"));
  temporaryDirectories.push(directory);
  return directory;
}

async function workspace(): Promise<{ repoRoot: string; cacheDir: string }> {
  const repoRoot = await temporaryDirectory();
  return { repoRoot, cacheDir: join(repoRoot, ".cache/osm") };
}

function captureOptions(
  repoRoot: string,
  cacheDir: string,
  impl: typeof fetch,
  overrides: Partial<CaptureOptions> = {},
): CaptureOptions {
  return {
    repoRoot,
    cacheDir,
    fetchImpl: impl,
    now: () => NOW,
    sleep: async () => undefined,
    attemptsPerEndpoint: 1,
    retryDelayMs: 0,
    ...overrides,
  };
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("buildCaptureQuery", () => {
  it("is one bounded request for signals and turn restrictions", () => {
    const query = buildCaptureQuery();
    expect(query).toContain("[out:json][timeout:300];");
    expect(query).toContain('node["highway"="traffic_signals"](38.68,-9.25,38.78,-9.12);');
    expect(query).toContain('relation["type"="restriction"](38.68,-9.25,38.78,-9.12);');
    expect(query).toContain("out body;");
    expect(query).not.toContain("out body geom");
    expect(query.match(/traffic_signals/gu)).toHaveLength(1);
    expect(query.match(/type"=/gu)).toHaveLength(1);
  });

  it("honours an explicit bbox without changing the statement shape", () => {
    const query = buildCaptureQuery({ south: 1, west: 2, north: 3, east: 4 });
    expect(query).toContain("(1,2,3,4)");
    expect(query.match(/out body/gu)).toHaveLength(1);
  });
});

describe("validateCaptureResponse", () => {
  it("accepts a real-shaped bounded response and records its source metadata", () => {
    const stats = validate(captureBody());
    expect(stats.version).toBe(0.6);
    expect(stats.generator).toContain("Overpass API");
    expect(stats.osmTimestampBase).toBe("2026-12-10T20:49:23Z");
    expect(stats.copyright).toContain("ODbL");
    expect(stats.counts).toMatchObject({
      total: 3,
      nodes: 2,
      relations: 1,
      signals: 2,
      restrictions: 1,
      restrictionsWithFrom: 1,
      restrictionsWithTo: 1,
      restrictionsWithViaNode: 1,
    });
  });

  it("rejects an HTML or XML mirror error page", () => {
    expect(() => validate("<html><body>504 Gateway Timeout</body></html>")).toThrow(/not JSON/u);
    expect(() => validate("<osm version='0.6'><note>error</note></osm>")).toThrow(/not JSON/u);
  });

  it("rejects an Overpass error payload or remark", () => {
    expect(() => validate('{"error":"Your queries are permanently banned"}')).toThrow(
      /no elements array/u,
    );
    expect(() =>
      validate(
        '{"version":0.6,"generator":"x","remark":"runtime error: open64: No such file","elements":[]}',
      ),
    ).toThrow(/Overpass error/u);
  });

  it("requires a numeric version and a generator string", () => {
    expect(() => validate(captureBody({ version: "0.6" }))).toThrow(/numeric version/u);
    expect(() => validate(captureBody({ generator: null }))).toThrow(/generator string/u);
    expect(() => validate(captureBody({ generator: "  " }))).toThrow(/generator string/u);
  });

  it("requires an ISO-8601 UTC OSM base timestamp", () => {
    expect(() => validate(captureBody({ timestamp: null }))).toThrow(
      /timestamp_osm_base is missing or not ISO-8601 UTC/u,
    );
    expect(() => validate(captureBody({ osm3s: false }))).toThrow(
      /timestamp_osm_base is missing or not ISO-8601 UTC/u,
    );
    expect(() => validate(captureBody({ timestamp: "2026-12-10 20:49:23" }))).toThrow(
      /timestamp_osm_base is missing or not ISO-8601 UTC/u,
    );
    expect(() => validate(captureBody({ timestamp: "2026-12-10T20:49:23+00:00" }))).toThrow(
      /timestamp_osm_base is missing or not ISO-8601 UTC/u,
    );
  });

  it("rejects an OSM base timestamp in the future", () => {
    expect(() => validate(captureBody({ timestamp: "2026-12-11T00:00:00Z" }))).toThrow(
      /is in the future/u,
    );
  });

  it("rejects nodes outside the declared bbox or with the wrong tag", () => {
    expect(() =>
      validate(
        captureBody({
          nodes: [{ id: 1, lat: 38.9, lon: -9.14, tags: { highway: "traffic_signals" } }],
        }),
      ),
    ).toThrow(/outside the declared bbox/u);
    expect(() =>
      validate(
        captureBody({ nodes: [{ id: 1, lat: 38.71, lon: -9.14, tags: { highway: "crossing" } }] }),
      ),
    ).toThrow(/query drift/u);
  });

  it("rejects query drift, duplicate ids and empty extracts", () => {
    expect(() =>
      validate(
        captureBody({ extraElements: [{ type: "way", id: 5, tags: { highway: "primary" } }] }),
      ),
    ).toThrow(/unexpected way\/5/u);
    expect(() =>
      validate(
        captureBody({
          nodes: [
            { id: 7, lat: 38.71, lon: -9.14, tags: { highway: "traffic_signals" } },
            { id: 7, lat: 38.72, lon: -9.15, tags: { highway: "traffic_signals" } },
          ],
        }),
      ),
    ).toThrow(/duplicate element node\/7/u);
    expect(() => validate(captureBody({ nodes: [], relations: [] }))).toThrow(
      /degraded capture: 0 traffic-signal node/u,
    );
  });

  it("counts incomplete restriction membership instead of rejecting it", () => {
    const relations: FixtureRelation[] = [
      {
        id: 900,
        tags: {
          type: "restriction",
          restriction: "no_left_turn",
          except: "bicycle;psv",
          implicit: "yes",
          "restriction:conditional": "no_left_turn @ (Mo-Fr)",
        },
        members: [
          { type: "way", ref: 501, role: "from" },
          { type: "way", ref: 502, role: "to" },
          { type: "node", ref: 1001, role: "via" },
        ],
      },
      {
        id: 901,
        tags: { type: "restriction", restriction: "only_straight_on" },
        members: [
          { type: "way", ref: 501, role: "from" },
          { type: "node", ref: 1001, role: "via" },
        ],
      },
      {
        id: 902,
        tags: { type: "restriction", "restriction:bicycle": "no_u_turn" },
        members: [
          { type: "node", ref: 1001, role: "via" },
          { type: "way", ref: 501, role: "location_hint" },
        ],
      },
    ];
    const stats = validate(captureBody({ relations }));
    expect(stats.counts).toMatchObject({
      restrictions: 3,
      restrictionsWithFrom: 2,
      restrictionsWithTo: 1,
      restrictionsWithViaNode: 3,
      restrictionsWithoutFrom: 1,
      restrictionsWithoutTo: 2,
      restrictionsWithoutVia: 0,
      conditionalRestrictions: 1,
      implicitRestrictions: 1,
      exceptRestrictions: 1,
      unexpectedMembers: 1,
    });
  });

  it("counts unknown restriction values without inventing semantics", () => {
    const stats = validate(
      captureBody({
        relations: [
          {
            id: 903,
            tags: { type: "restriction", restriction: "keep_left" },
            members: [{ type: "way", ref: 501, role: "from" }],
          },
        ],
      }),
    );
    expect(stats.counts.unknownRestrictionKinds).toBe(1);
  });
});

describe("captureGapNotes", () => {
  it("records incomplete membership and conditional legality as source gaps", () => {
    const stats = validate(
      captureBody({
        relations: [
          {
            id: 900,
            tags: {
              type: "restriction",
              restriction: "no_left_turn",
              "restriction:conditional": "x",
            },
            members: [{ type: "node", ref: 1, role: "via" }],
          },
        ],
      }),
    );
    const gaps = captureGapNotes(stats.counts).join("\n");
    expect(gaps).toContain("way-only");
    expect(gaps).toContain("no `from` way member");
    expect(gaps).toContain("no `to` way member");
    expect(gaps).toContain("restriction:conditional");
    expect(gaps).toContain("W04 road graph");
  });
});

describe("assertGeneratedPathOutsideGit", () => {
  it("accepts .cache paths and paths outside the repository", async () => {
    const repoRoot = await temporaryDirectory();
    const outside = await temporaryDirectory();
    expect(() =>
      assertGeneratedPathOutsideGit(repoRoot, join(repoRoot, ".cache/osm/x.json")),
    ).not.toThrow();
    expect(() => assertGeneratedPathOutsideGit(repoRoot, join(outside, "x.json"))).not.toThrow();
  });

  it("rejects source-tree targets including the repository root", async () => {
    const repoRoot = await temporaryDirectory();
    expect(() => assertGeneratedPathOutsideGit(repoRoot, repoRoot)).toThrow(
      /must not be the repository root/u,
    );
    expect(() =>
      assertGeneratedPathOutsideGit(repoRoot, join(repoRoot, "tools/osm/controls.json")),
    ).toThrow(/must be written under \.cache\//u);
    expect(() =>
      assertGeneratedPathOutsideGit(repoRoot, join(repoRoot, ".cache-old/controls.json")),
    ).toThrow(/must be written under \.cache\//u);
  });
});

describe("captureRoadControls", () => {
  it("downloads one bounded response and writes raw bytes plus provenance", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const { impl, calls } = fakeFetch(() => new Response(text, { status: 200 }));

    const result = await captureRoadControls(captureOptions(repoRoot, cacheDir, impl));

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(DECLARED_ENDPOINTS[0]?.url);
    expect(new URLSearchParams(calls[0]?.body).get("data")).toBe(buildCaptureQuery());
    expect(result.origin).toBe("network");
    expect(result.reused).toBe(false);
    expect(result.bytes).toBe(Buffer.byteLength(text));
    expect(await readFile(result.dataPath, "utf8")).toBe(text);

    const meta = JSON.parse(await readFile(result.metaPath, "utf8")) as Record<string, unknown>;
    expect(meta.schema).toBe(ROAD_FIDELITY_CAPTURE_SCHEMA);
    expect(meta.cacheKey).toBe("controls");
    expect(meta.origin).toBe("network");
    expect(meta.attribution).toContain("OpenStreetMap");
    expect(meta.license).toBe("ODbL-1.0");
    const response = meta.response as Record<string, unknown>;
    expect(response.sha256).toBe(hash(text));
    expect(response.bytes).toBe(Buffer.byteLength(text));
    expect(response.osmTimestampBase).toBe("2026-12-10T20:49:23Z");
    expect(meta.endpoint).toMatchObject({ id: "ovp-dresel-systems" });
    expect(result.record.elements.signals).toBe(2);
    expect(result.record.gaps.length).toBeGreaterThan(0);
  });

  it("reuses a valid cache without any network call", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const first = fakeFetch(() => new Response(text, { status: 200 }));
    await captureRoadControls(captureOptions(repoRoot, cacheDir, first.impl));

    const second = fakeFetch(() => {
      throw new Error("network must not be used");
    });
    const result = await captureRoadControls(captureOptions(repoRoot, cacheDir, second.impl));

    expect(second.calls).toHaveLength(0);
    expect(result.origin).toBe("cache");
    expect(result.reused).toBe(true);
    expect(result.stale).toBe(false);
    expect(result.record.response.sha256).toBe(hash(text));
  });

  it("falls over to the next declared endpoint after a gateway error", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const { impl, calls } = fakeFetch((url) =>
      url.includes("ovp.dresel.systems")
        ? new Response("504 Gateway Timeout", { status: 504 })
        : new Response(text, { status: 200 }),
    );

    const result = await captureRoadControls(captureOptions(repoRoot, cacheDir, impl));

    expect(calls).toHaveLength(2);
    expect(result.record.endpoint?.id).toBe("overpass-api-z");
    expect(result.requests).toBe(2);
  });

  it("refuses to replace a good cache when a refresh fails", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const first = fakeFetch(() => new Response(text, { status: 200 }));
    const seeded = await captureRoadControls(captureOptions(repoRoot, cacheDir, first.impl));
    const dataBefore = await readFile(seeded.dataPath);
    const metaBefore = await readFile(seeded.metaPath);

    const failing = fakeFetch(() => new Response("bad gateway", { status: 502 }));
    await expect(
      captureRoadControls(
        captureOptions(repoRoot, cacheDir, failing.impl, {
          refresh: true,
          endpoints: [DECLARED_ENDPOINTS[0] as (typeof DECLARED_ENDPOINTS)[number]],
        }),
      ),
    ).rejects.toThrow(/HTTP 502/u);

    expect(await readFile(seeded.dataPath)).toEqual(dataBefore);
    expect(await readFile(seeded.metaPath)).toEqual(metaBefore);
  });

  it("refreshes when asked and records the new checksum", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const firstText = captureBody();
    const first = fakeFetch(() => new Response(firstText, { status: 200 }));
    const seeded = await captureRoadControls(captureOptions(repoRoot, cacheDir, first.impl));

    const secondText = captureBody({
      nodes: [{ id: 2001, lat: 38.73, lon: -9.13, tags: { highway: "traffic_signals" } }],
    });
    const second = fakeFetch(() => new Response(secondText, { status: 200 }));
    const result = await captureRoadControls(
      captureOptions(repoRoot, cacheDir, second.impl, { refresh: true }),
    );

    expect(second.calls).toHaveLength(1);
    expect(result.origin).toBe("network");
    expect(result.record.response.sha256).toBe(hash(secondText));
    expect(result.record.response.sha256).not.toBe(seeded.record.response.sha256);
    expect(result.record.elements.signals).toBe(1);
  });

  it("reuses a stale cache when the network fails outside refresh", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const first = fakeFetch(() => new Response(text, { status: 200 }));
    await captureRoadControls(captureOptions(repoRoot, cacheDir, first.impl));

    const failing = fakeFetch(() => new Response("down", { status: 503 }));
    const result = await captureRoadControls(
      captureOptions(repoRoot, cacheDir, failing.impl, {
        now: () => LATER,
        maxAgeHours: 1,
      }),
    );

    expect(result.origin).toBe("cache");
    expect(result.reused).toBe(true);
    expect(result.stale).toBe(true);
    expect(result.record.response.sha256).toBe(hash(text));
  });

  it("never fetches in offline mode and reports a missing cache", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const { impl, calls } = fakeFetch(() => new Response(captureBody(), { status: 200 }));

    await expect(
      captureRoadControls(captureOptions(repoRoot, cacheDir, impl, { offline: true })),
    ).rejects.toThrow(/offline: no valid cached capture/u);
    expect(calls).toHaveLength(0);

    const seeded = fakeFetch(() => new Response(captureBody(), { status: 200 }));
    await captureRoadControls(captureOptions(repoRoot, cacheDir, seeded.impl));
    const offline = fakeFetch(() => {
      throw new Error("network must not be used");
    });
    const result = await captureRoadControls(
      captureOptions(repoRoot, cacheDir, offline.impl, { offline: true }),
    );
    expect(offline.calls).toHaveLength(0);
    expect(result.origin).toBe("cache");
  });

  it("reuses a stale cache offline and marks it stale", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const first = fakeFetch(() => new Response(captureBody(), { status: 200 }));
    await captureRoadControls(captureOptions(repoRoot, cacheDir, first.impl));

    const offline = fakeFetch(() => {
      throw new Error("network must not be used");
    });
    const result = await captureRoadControls(
      captureOptions(repoRoot, cacheDir, offline.impl, {
        offline: true,
        now: () => LATER,
        maxAgeHours: 1,
      }),
    );
    expect(result.stale).toBe(true);
    expect(result.origin).toBe("cache");
  });

  it("detects a corrupted cache and refetches only when online", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const first = fakeFetch(() => new Response(captureBody(), { status: 200 }));
    const seeded = await captureRoadControls(captureOptions(repoRoot, cacheDir, first.impl));
    await writeFile(seeded.dataPath, captureBody({ nodes: [] }), "utf8");

    const offline = fakeFetch(() => new Response(captureBody(), { status: 200 }));
    await expect(
      captureRoadControls(captureOptions(repoRoot, cacheDir, offline.impl, { offline: true })),
    ).rejects.toThrow(/offline: cached capture is unusable/u);
    expect(offline.calls).toHaveLength(0);

    const online = fakeFetch(() => new Response(captureBody(), { status: 200 }));
    const result = await captureRoadControls(captureOptions(repoRoot, cacheDir, online.impl));
    expect(online.calls).toHaveLength(1);
    expect(result.origin).toBe("network");
  });

  it("imports an existing response with provenance and no network", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const importFile = join(await temporaryDirectory(), "controls.json");
    const text = captureBody();
    await writeFile(importFile, text, "utf8");

    const { impl, calls } = fakeFetch(() => {
      throw new Error("network must not be used");
    });
    const result = await captureRoadControls(
      captureOptions(repoRoot, cacheDir, impl, { importPath: importFile }),
    );

    expect(calls).toHaveLength(0);
    expect(result.origin).toBe("import");
    expect(result.record.origin).toBe("import");
    expect(result.record.endpoint).toBeNull();
    expect(result.record.importedFrom).toBe(importFile);
    expect(await readFile(result.dataPath, "utf8")).toBe(text);
    const meta = JSON.parse(await readFile(result.metaPath, "utf8")) as Record<string, unknown>;
    expect(meta.importedFrom).toBe(importFile);
    expect(meta.origin).toBe("import");
  });

  it("rejects an import outside the declared bbox and writes nothing", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const importFile = join(await temporaryDirectory(), "controls.json");
    await writeFile(
      importFile,
      captureBody({
        nodes: [{ id: 9, lat: 39.5, lon: -9.14, tags: { highway: "traffic_signals" } }],
      }),
      "utf8",
    );
    const { impl } = fakeFetch(() => new Response(captureBody(), { status: 200 }));
    const paths = capturePaths(cacheDir);

    await expect(
      captureRoadControls(captureOptions(repoRoot, cacheDir, impl, { importPath: importFile })),
    ).rejects.toThrow(/outside the declared bbox/u);
    await expect(readFile(paths.dataPath, "utf8")).rejects.toThrow();
  });

  it("loads and revalidates a cache independently", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const fetchImpl = fakeFetch(() => new Response(text, { status: 200 }));
    await captureRoadControls(captureOptions(repoRoot, cacheDir, fetchImpl.impl));

    const loaded = await loadCachedCapture(cacheDir, { now: NOW });
    expect(loaded?.record.response.sha256).toBe(hash(text));
    expect(loaded?.stats.counts.signals).toBe(2);
    expect(loaded?.stale).toBe(false);
    expect(await loadCachedCapture(join(repoRoot, "missing"), { now: NOW })).toBeNull();
  });
});

describe("parseCaptureArgs", () => {
  it("defaults to the contract cache and all declared endpoints", () => {
    const options = parseCaptureArgs([]);
    expect(options.cacheDir).toBe(".cache/osm");
    expect(options.refresh).toBe(false);
    expect(options.offline).toBe(false);
    expect(options.endpoints.map((endpoint) => endpoint.id)).toEqual([
      "ovp-dresel-systems",
      "overpass-api-z",
      "overpass-api-de",
      "maps-vk-com",
      "maps-mail-ru",
    ]);
  });

  it("parses cache, age, import and endpoint flags", () => {
    const options = parseCaptureArgs([
      "--cache",
      "/tmp/lisboa-cache",
      "--max-age-hours",
      "6",
      "--endpoint",
      "maps-vk-com",
      "--import",
      "/tmp/controls.json",
      "--quiet",
      "--json",
      "--dry-run",
    ]);
    expect(options.cacheDir).toBe("/tmp/lisboa-cache");
    expect(options.maxAgeHours).toBe(6);
    expect(options.endpoints.map((endpoint) => endpoint.id)).toEqual(["maps-vk-com"]);
    expect(options.importPath).toBe("/tmp/controls.json");
    expect(options.quiet).toBe(true);
    expect(options.json).toBe(true);
    expect(options.dryRun).toBe(true);
  });

  it("rejects unknown endpoints, conflicting modes and invalid ages", () => {
    expect(() => parseCaptureArgs(["--endpoint", "not-declared"])).toThrow(
      /unknown endpoint 'not-declared'/u,
    );
    expect(() => parseCaptureArgs(["--offline", "--refresh"])).toThrow(/cannot be combined/u);
    expect(() => parseCaptureArgs(["--import", "x.json", "--refresh"])).toThrow(
      /cannot be combined/u,
    );
    expect(() => parseCaptureArgs(["--max-age-hours", "0"])).toThrow(/positive number/u);
    expect(() => parseCaptureArgs(["--max-age-hours", "soon"])).toThrow(/positive number/u);
    expect(() => parseCaptureArgs(["--bogus"])).toThrow(/unknown argument/u);
  });

  it("resolves declared endpoint ids without duplicates", () => {
    expect(resolveCaptureEndpoints(["maps-mail-ru", "maps-mail-ru"])).toHaveLength(1);
    expect(resolveCaptureEndpoints(["overpass-api-de", "overpass-api-z"])).toHaveLength(2);
  });
});

describe("capture formatting", () => {
  it("writes one parseable JSON document to stdout when reusing the cache", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody({ timestamp: new Date().toISOString() });
    const { impl } = fakeFetch(() => new Response(text));
    await captureRoadControls({
      repoRoot,
      cacheDir,
      fetchImpl: impl,
    });

    const cli = fileURLToPath(new URL("./road-fidelity-capture-cli.mjs", import.meta.url));
    const output = execFileSync(
      process.execPath,
      [cli, "--cache", cacheDir, "--offline", "--json"],
      { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );

    expect(JSON.parse(output)).toMatchObject({
      response: { sha256: hash(text) },
      elements: { signals: 2, restrictions: 1 },
    });
  });

  it("prints the exact checksum, bytes, gaps and attribution", async () => {
    const { repoRoot, cacheDir } = await workspace();
    const text = captureBody();
    const fetchImpl = fakeFetch(() => new Response(text, { status: 200 }));
    const result = await captureRoadControls(captureOptions(repoRoot, cacheDir, fetchImpl.impl));

    const report = formatCaptureResult(result);
    expect(report).toContain(`SHA-256: ${hash(text)}`);
    expect(report).toContain(`Bytes: ${Buffer.byteLength(text).toLocaleString("en-GB")}`);
    expect(report).toContain("Source gaps:");
    expect(report).toContain("Attribution: © OpenStreetMap contributors");
    expect(report).toContain("2 signals, 1 restrictions");

    const summary = formatCaptureSummary(result);
    expect(summary).toContain(`${Buffer.byteLength(text)} bytes`);
    expect(summary).toContain(hash(text));
    expect(summary).toContain(result.dataPath);
  });
});
