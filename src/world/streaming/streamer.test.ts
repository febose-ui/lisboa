import { describe, expect, it } from "vitest";
import type { ChunkId, ChunkLoader, WorldChunk } from "../../contracts";
import {
  buildWorld,
  createChunkStreamer,
  createFetchChunkLoader,
  createMemoryChunkLoader,
  decodeWorldChunk,
  parseChunkManifest,
  resolveManifestAsset,
  sampleGrid,
} from "./index";
import { createMultiTileFixture } from "../../../tools/chunks/fixture";

const fixture = createMultiTileFixture();
const build = buildWorld(fixture);
const assets = new Map(build.tiles.map((tile) => [tile.path, tile.bytes]));
const baseLoader = createMemoryChunkLoader(assets);

interface RecordedRequest {
  readonly id: ChunkId;
  readonly lod: number;
  readonly bytes: number;
}

function instrumented(delayMs = 0) {
  const requests: RecordedRequest[] = [];
  let inFlight = 0;
  let peakInFlight = 0;
  const loader: ChunkLoader = async (entry, lod, signal) => {
    inFlight += 1;
    peakInFlight = Math.max(peakInFlight, inFlight);
    const asset = resolveManifestAsset(entry, lod)!;
    requests.push({ id: entry.id, lod, bytes: assets.get(asset.url)?.byteLength ?? 0 });
    try {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      return await baseLoader(entry, lod, signal);
    } finally {
      inFlight -= 1;
    }
  };
  return {
    loader,
    requests,
    stats: () => ({ inFlight, peakInFlight, bytes: requests.reduce((sum, r) => sum + r.bytes, 0) }),
  };
}

function streamerWith(
  loader: ChunkLoader,
  options: Partial<Parameters<typeof createChunkStreamer>[0]> = {},
) {
  return createChunkStreamer({
    manifest: build.result.manifest,
    loader,
    viewDistance: 450,
    unloadDistance: 700,
    lod0Distance: 300,
    lod1Distance: 600,
    concurrency: 2,
    ...options,
  });
}

describe("ChunkStreamer", () => {
  it("reconciles quality distances without requiring a moving focus", async () => {
    const streamer = streamerWith(instrumented().loader);
    await streamer.update({ x: 625, z: 625 });
    await streamer.setDistances({ viewDistance: 100, unloadDistance: 180, lod0Distance: 70 });
    expect(streamer.loaded.size).toBe(1);
    await streamer.setDistances({ viewDistance: 450, unloadDistance: 700, lod0Distance: 300 });
    expect(streamer.loaded.size).toBe(9);
    streamer.dispose();
  });
  it("loads only nearby tiles, nearest first, within the concurrency cap", async () => {
    const probe = instrumented();
    const streamer = streamerWith(probe.loader);
    await streamer.update({ x: 625, z: 625 });

    expect(streamer.loaded.size).toBe(9);
    expect(probe.requests).toHaveLength(9);
    expect(new Set(probe.requests.map((request) => request.id)).size).toBe(9);
    expect(probe.requests[0]!.id).toBe("2,2");
    expect(probe.stats().peakInFlight).toBeLessThanOrEqual(2);
    expect(probe.stats().bytes).toBeLessThan(80 * 1024);
    expect(probe.stats().bytes).toBeLessThan(
      build.tiles.reduce((sum, tile) => sum + tile.bytes.byteLength, 0) * 0.15,
    );
    expect(streamer.diagnostics.loaded).toBe(9);
    expect(streamer.diagnostics.inFlight).toBe(0);

    expect(streamer.loaded.get("2,2")!.lod).toBe(0);
    expect(streamer.loaded.get("1,1")!.lod).toBe(1);
    expect(streamer.loaded.get("3,3")!.lod).toBe(1);
  });

  it("pumps work queued after an empty drain started", async () => {
    const probe = instrumented();
    const streamer = streamerWith(probe.loader);
    const away = streamer.update({ x: 5000, z: 5000 });
    const nearby = streamer.update({ x: 625, z: 625 });
    await Promise.all([away, nearby]);
    expect(streamer.loaded.size).toBe(9);
  });

  it("reorders the pending queue when the focus moves closer to other tiles", async () => {
    const probe = instrumented(5);
    const streamer = streamerWith(probe.loader, { concurrency: 1 });
    const first = streamer.update({ x: 625, z: 625 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = streamer.update({ x: 375, z: 625 });
    await Promise.all([first, second]);
    expect(streamer.loaded.size).toBe(9);
    expect(probe.stats().peakInFlight).toBe(1);
  });

  it("evicts everything once the focus leaves the unload radius", async () => {
    const probe = instrumented();
    const streamer = streamerWith(probe.loader);
    await streamer.update({ x: 625, z: 625 });
    const unloaded: ChunkId[] = [];
    streamer.onUnload((chunk) => unloaded.push(chunk.id));
    const requestCount = probe.requests.length;

    await streamer.update({ x: 5000, z: 5000 });

    expect(streamer.loaded.size).toBe(0);
    expect(unloaded).toHaveLength(9);
    expect(probe.requests).toHaveLength(requestCount);
    expect(streamer.diagnostics.loaded).toBe(0);
  });

  it("switches a retained tile to a coarser LOD when it moves away", async () => {
    const probe = instrumented();
    const streamer = streamerWith(probe.loader, { lod0Distance: 100 });
    await streamer.update({ x: 625, z: 625 });
    expect(streamer.loaded.get("2,2")!.lod).toBe(0);

    const unloaded: ChunkId[] = [];
    streamer.onUnload((chunk) => unloaded.push(chunk.id));
    await streamer.update({ x: 825, z: 625 });

    expect(streamer.loaded.get("2,2")).toBeDefined();
    expect(streamer.loaded.get("2,2")!.lod).toBe(1);
    expect(unloaded).toContain("2,2");
    expect(probe.requests.filter((request) => request.id === "2,2")).toHaveLength(2);
  });

  it("keeps the existing mesh when focus moves back and forth along a LOD boundary", async () => {
    const probe = instrumented();
    const streamer = streamerWith(probe.loader, { lod0Distance: 100, lodHysteresis: 20 });
    for (const x of [710, 738, 722, 740]) await streamer.update({ x, z: 625 });
    expect(streamer.loaded.get("2,2")?.lod).toBe(0);
    await streamer.update({ x: 750, z: 625 });
    expect(streamer.loaded.get("2,2")?.lod).toBe(1);
    await streamer.update({ x: 716, z: 625 });
    expect(streamer.loaded.get("2,2")?.lod).toBe(1);
    await streamer.update({ x: 700, z: 625 });
    expect(streamer.loaded.get("2,2")?.lod).toBe(0);
    expect(probe.requests.filter(({ id }) => id === "2,2").map(({ lod }) => lod)).toEqual([
      0, 1, 0,
    ]);
  });

  it("publishes a tile only when its installation slot completes", async () => {
    let release!: () => void;
    let reached!: () => void;
    const arrived = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const slot = new Promise<void>((resolve) => {
      release = resolve;
    });
    const streamer = streamerWith(baseLoader, {
      viewDistance: 100,
      beforeInstall() {
        reached();
        return slot;
      },
    });
    const updating = streamer.update({ x: 625, z: 625 });
    await arrived;
    expect(streamer.loaded.size).toBe(0);
    release();
    await updating;
    expect(streamer.loaded.get("2,2")?.lod).toBe(0);
  });

  it("caps concurrent requests at the configured value", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let active = 0;
    let peak = 0;
    const gated: ChunkLoader = async (entry, lod, signal) => {
      active += 1;
      peak = Math.max(peak, active);
      try {
        await gate;
        return await baseLoader(entry, lod, signal);
      } finally {
        active -= 1;
      }
    };
    const streamer = streamerWith(gated, { concurrency: 2 });
    const update = streamer.update({ x: 625, z: 625 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(active).toBe(2);
    expect(streamer.diagnostics.inFlight).toBe(2);
    release();
    await update;
    expect(peak).toBe(2);
    expect(streamer.loaded.size).toBe(9);
  });

  it("aborts in-flight work and drops chunks on dispose", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gated: ChunkLoader = async (entry, lod, signal) => {
      await gate;
      return baseLoader(entry, lod, signal);
    };
    const streamer = streamerWith(gated, { concurrency: 1 });
    const update = streamer.update({ x: 625, z: 625 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(streamer.diagnostics.inFlight).toBe(1);
    streamer.dispose();
    release();
    await update;
    expect(streamer.loaded.size).toBe(0);
    expect(streamer.diagnostics.aborted).toBeGreaterThanOrEqual(1);
  });

  it("samples and raycasts across a tile seam", async () => {
    const streamer = streamerWith(baseLoader, { viewDistance: 300, lod0Distance: 300 });
    await streamer.update({ x: 500, z: 500 });
    expect(streamer.loaded.size).toBe(4);

    const height = streamer.getHeightAt(500, 500);
    expect(height).toBeDefined();
    expect(height!).toBeCloseTo(sampleGrid(fixture.heightmap, 500, 500)!, 4);
    const west = streamer.getHeightAt(499.99, 500)!;
    const east = streamer.getHeightAt(500.01, 500)!;
    expect(Math.abs(west - east)).toBeLessThan(0.05);

    const hit = streamer.raycastGround(
      { x: 500, y: height! + 100, z: 500 },
      { x: 0, y: -1, z: 0 },
      300,
    );
    expect(hit).toBeDefined();
    expect(hit!.position.y).toBeCloseTo(height!, 0);
    expect(hit!.distance).toBeCloseTo(100, 0);
    expect(hit!.normal.y).toBeGreaterThan(0.5);
    expect(hit!.chunkId).toBe("2,2");
  });

  it("returns undefined for ground queries outside loaded tiles", () => {
    const streamer = streamerWith(baseLoader);
    expect(streamer.getHeightAt(5000, 5000)).toBeUndefined();
    expect(
      streamer.raycastGround({ x: 5000, y: 100, z: 5000 }, { x: 0, y: -1, z: 0 }, 200),
    ).toBeUndefined();
  });

  it("uses the last fractional metre of a short ray", async () => {
    const streamer = streamerWith(baseLoader, { viewDistance: 1 });
    await streamer.update({ x: 625, z: 625 });
    const height = streamer.getHeightAt(625, 625)!;
    const origin = { x: 625, y: height + 0.25, z: 625 };
    const direction = { x: 0, y: -1, z: 0 };
    expect(streamer.raycastGround(origin, direction, 0.2)).toBeUndefined();
    expect(streamer.raycastGround(origin, direction, 0.3)?.distance).toBeCloseTo(0.25, 4);
  });

  it("retries a tile when a loader throws before returning a promise", async () => {
    let attempts = 0;
    const streamer = streamerWith(
      (entry, lod, signal) => {
        if (attempts++ === 0) throw new Error("Temporary loader failure");
        return baseLoader(entry, lod, signal);
      },
      { viewDistance: 1 },
    );
    const focus = { x: 625, z: 625 };
    await streamer.update(focus);
    expect(streamer.diagnostics.failed).toBe(1);
    await streamer.update(focus);
    expect(streamer.loaded.get("2,2")).toBeDefined();
  });

  it("unsubscribes load and unload listeners", async () => {
    const streamer = streamerWith(baseLoader);
    const seen: WorldChunk[] = [];
    const unsubscribe = streamer.onLoad((chunk) => seen.push(chunk));
    await streamer.update({ x: 625, z: 625 });
    expect(seen).toHaveLength(9);
    unsubscribe();
    await streamer.update({ x: 5000, z: 5000 });
    expect(seen).toHaveLength(9);
  });
});

describe("fetch loader", () => {
  it("resolves manifest-relative asset URLs", async () => {
    const urls: string[] = [];
    const loader = createFetchChunkLoader("https://example.test/world/manifest.json", {
      fetch: async (input) => {
        urls.push(String(input));
        return new Response(assets.get("chunks/0_0.l1.bin")!.slice().buffer as ArrayBuffer, {
          status: 200,
        });
      },
    });
    const chunk = await loader(build.result.manifest.chunks[0]!, 1, new AbortController().signal);
    expect(urls).toEqual(["https://example.test/world/chunks/0_0.l1.bin"]);
    expect(chunk.id).toBe("0,0");
    expect(chunk.lod).toBe(1);
  });

  it("falls back to the closest published LOD", async () => {
    const urls: string[] = [];
    const loader = createFetchChunkLoader("/world/manifest.json", {
      fetch: async (input) => {
        urls.push(String(input));
        return new Response(assets.get("chunks/0_0.l1.bin")!.slice().buffer as ArrayBuffer, {
          status: 200,
        });
      },
    });
    await loader(build.result.manifest.chunks[0]!, 2, new AbortController().signal);
    expect(urls[0]).toBe("http://localhost/world/chunks/0_0.l1.bin");
  });

  it("validates manifest structure before use", () => {
    expect(() => parseChunkManifest({ ...build.result.manifest, tileSize: 200 })).toThrow();
    const missing = JSON.parse(build.manifestText);
    missing.chunks[0].lods[0] = null;
    expect(() => parseChunkManifest(missing)).toThrow();
  });

  it("rejects manifest and chunk bounds that are not finite ordered rectangles", () => {
    const inverted = JSON.parse(build.manifestText);
    inverted.bounds = { minX: 10, minZ: 0, maxX: 10, maxZ: 10 };
    expect(() => parseChunkManifest(inverted)).toThrow(/bounds/);

    const nonFinite = JSON.parse(build.manifestText);
    nonFinite.bounds.maxX = null;
    expect(() => parseChunkManifest(nonFinite)).toThrow(/bounds/);

    const chunk = JSON.parse(build.manifestText);
    chunk.chunks[0].bounds = { minX: 0, minZ: 0, maxX: 250 };
    expect(() => parseChunkManifest(chunk)).toThrow(/bounds/);
  });
});

describe("binary decoder", () => {
  it("decodes the first LOD0 tile directly", () => {
    const chunk = decodeWorldChunk(assets.get("chunks/0_0.l0.bin")!);
    expect(chunk.lod).toBe(0);
    expect(chunk.terrain.heightmap.columns).toBe(51);
  });
});
