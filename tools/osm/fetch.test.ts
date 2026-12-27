import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_OVERPASS_ENDPOINTS,
  buildQuery,
  buildWayIdQuery,
  fetchOsmLayers,
  formatBbox,
  queryCacheKey,
  splitBbox,
} from "./fetch";
import { parseOverpassResponse } from "./osm-types";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = readFileSync(join(HERE, "fixtures/osm-sample.json"), "utf8");
const BBOX = { south: 38.68, west: -9.25, north: 38.78, east: -9.12 };

const tempDirs: string[] = [];

function tempCache(): string {
  const dir = mkdtempSync(join(tmpdir(), "lisboa-w01-fetch-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Overpass fetch and cache", () => {
  it("builds bbox queries for every layer", () => {
    const roads = buildQuery("roads", BBOX);
    expect(roads).toContain('way["highway"]');
    expect(roads).toContain('way["railway"');
    expect(roads).toContain("out body geom;");
    expect(buildQuery("buildings", BBOX)).toContain('relation["building"]');
    expect(buildQuery("areas", BBOX)).toContain('way["landuse"]');
    expect(buildQuery("areas", BBOX)).not.toContain('["natural"="water"]');
    expect(buildQuery("pois", BBOX)).toContain('node["amenity"]');
    expect(buildQuery("waterways", BBOX)).toContain('way["natural"="water"]');
    expect(buildQuery("waterways", BBOX)).toContain("out body geom;");
    expect(buildQuery("waterrelations", BBOX)).toContain('relation["natural"="water"]');
    expect(buildQuery("waterrelations", BBOX)).toContain("out body;");
    expect(buildQuery("waterrelations", BBOX)).not.toContain("out body geom;");
    expect(buildWayIdQuery([1, 2, 3])).toContain("way(id:1,2,3)");
    expect(buildWayIdQuery([1, 2, 3])).toContain("out body geom;");
    expect(formatBbox(BBOX)).toBe("38.68,-9.25,38.78,-9.12");
  });

  it("splits the contract bbox into four quadrants", () => {
    const quadrants = splitBbox(BBOX, 2, 2);
    expect(quadrants).toHaveLength(4);
    expect(quadrants[0]).toEqual({ south: 38.68, west: -9.25, north: 38.73, east: -9.185 });
    expect(quadrants[3]).toEqual({ south: 38.73, west: -9.185, north: 38.78, east: -9.12 });
  });

  it("uses filesystem-safe deterministic cache keys", () => {
    const key = queryCacheKey("buildings", BBOX);
    expect(key).not.toContain("/");
    expect(key).toBe(queryCacheKey("buildings", { ...BBOX }));
    expect(queryCacheKey("roads", BBOX)).not.toBe(key);
  });

  it("defaults to working Overpass hosts and identifies itself with a User-Agent", async () => {
    expect(DEFAULT_OVERPASS_ENDPOINTS).toContain("https://overpass-api.de/api/interpreter");
    expect(DEFAULT_OVERPASS_ENDPOINTS).toContain("https://z.overpass-api.de/api/interpreter");
    const cacheDir = tempCache();
    const headersSeen: Array<Record<string, string>> = [];
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      headersSeen.push({ ...(init?.headers as Record<string, string>) });
      return new Response(FIXTURE, { status: 200 });
    }) as unknown as typeof fetch;

    await fetchOsmLayers({
      cacheDir,
      fetchImpl,
      attemptsPerEndpoint: 1,
      retryDelayMs: 0,
      jobDelayMs: 0,
    });
    expect(headersSeen.length).toBeGreaterThan(0);
    for (const headers of headersSeen) {
      expect(headers["User-Agent"]).toMatch(/^LISBOA-.*OSM ODbL/u);
      expect(headers.Accept).toBe("application/json");
    }
  });

  it("falls back after an Overpass 406 rejection", async () => {
    const cacheDir = tempCache();
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      seen.push(url);
      if (url.includes("rejecting")) return new Response("406 Not Acceptable", { status: 406 });
      return new Response(FIXTURE, { status: 200 });
    }) as unknown as typeof fetch;

    const result = await fetchOsmLayers({
      cacheDir,
      fetchImpl,
      endpoints: ["https://rejecting.test", "https://accepting.test"],
      attemptsPerEndpoint: 1,
      retryDelayMs: 0,
      jobDelayMs: 0,
    });
    expect(seen.filter((url) => url === "https://rejecting.test")).toHaveLength(67);
    expect(result.records.every((record) => record.endpoint === "https://accepting.test")).toBe(
      true,
    );
  });

  it("downloads, deduplicates and caches every layer", async () => {
    const cacheDir = tempCache();
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(FIXTURE, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const first = await fetchOsmLayers({
      cacheDir,
      fetchImpl,
      endpoints: ["https://example.test"],
      attemptsPerEndpoint: 2,
      retryDelayMs: 0,
      jobDelayMs: 0,
    });
    expect(calls).toBe(67);
    expect(first.requests).toBe(67);
    expect(first.elements).toHaveLength(26);
    expect(first.osmTimestamp).toBe("2026-12-10T10:46:36Z");
    expect(first.records.every((record) => !record.cached)).toBe(true);

    const second = await fetchOsmLayers({
      cacheDir,
      fetchImpl,
      endpoints: ["https://example.test"],
      attemptsPerEndpoint: 2,
      retryDelayMs: 0,
      jobDelayMs: 0,
    });
    expect(calls).toBe(67);
    expect(second.requests).toBe(0);
    expect(second.elements).toHaveLength(26);
    expect(second.records.every((record) => record.cached)).toBe(true);
    expect(second.records.every((record) => record.sha256.length === 64)).toBe(true);
  });

  it("falls back to the next endpoint after an HTTP error", async () => {
    const cacheDir = tempCache();
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      seen.push(url);
      if (url.includes("broken")) return new Response("upstream timeout", { status: 504 });
      return new Response(FIXTURE, { status: 200 });
    }) as unknown as typeof fetch;

    const result = await fetchOsmLayers({
      cacheDir,
      fetchImpl,
      endpoints: ["https://broken.test", "https://working.test"],
      attemptsPerEndpoint: 2,
      retryDelayMs: 0,
      jobDelayMs: 0,
    });
    expect(result.requests).toBe(67);
    expect(result.records.every((record) => record.endpoint === "https://working.test")).toBe(true);
    expect(seen.filter((url) => url === "https://broken.test")).toHaveLength(134);
  });

  it("reports an exact blocker when every endpoint fails", async () => {
    const cacheDir = tempCache();
    const fetchImpl = (async () =>
      new Response("permanently banned", { status: 403 })) as unknown as typeof fetch;
    await expect(
      fetchOsmLayers({
        cacheDir,
        fetchImpl,
        endpoints: ["https://blocked.test"],
        attemptsPerEndpoint: 1,
        retryDelayMs: 0,
        jobDelayMs: 0,
      }),
    ).rejects.toThrow(/Overpass fetch failed[\s\S]*HTTP 403/);
  });

  it("rejects HTML instead of silently accepting an error page", () => {
    expect(() => parseOverpassResponse("<html>504</html>", "mirror")).toThrow(/not JSON/);
    expect(() => parseOverpassResponse('{"elements":[]}', "mirror")).not.toThrow();
    expect(() => parseOverpassResponse('{"remark":"runtime error"}', "mirror")).toThrow(/error/i);
  });
});
