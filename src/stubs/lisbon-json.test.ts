import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJsonAsset } from "./lisbon-json";

afterEach(() => vi.unstubAllGlobals());

describe("generated JSON assets", () => {
  it("reads a gzipped sibling without the host compressing it", async () => {
    const fetch = vi.fn(async (input: string | URL) => {
      expect(String(input)).toBe("https://example.test/lisbon/cut-streets.json.gz");
      return new Response(gzipSync(JSON.stringify({ version: 1, ok: true })), {
        headers: { "content-type": "application/gzip" },
      });
    });
    vi.stubGlobal("fetch", fetch);
    await expect(
      fetchJsonAsset(new URL("https://example.test/lisbon/cut-streets.json")),
    ).resolves.toEqual({ version: 1, ok: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to the plain file when the gzipped one is missing or an SPA page", async () => {
    const missing = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ version: 1, plain: true }));
    vi.stubGlobal("fetch", missing);
    await expect(
      fetchJsonAsset(new URL("https://example.test/lisbon/tile-margins.json")),
    ).resolves.toEqual({ version: 1, plain: true });
    expect(missing).toHaveBeenCalledTimes(2);
    const spa = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html></html>", { headers: { "content-type": "text/html" } }),
      )
      .mockResolvedValueOnce(Response.json({ version: 1, plain: true }));
    vi.stubGlobal("fetch", spa);
    await expect(
      fetchJsonAsset(new URL("https://example.test/lisbon/tile-margins.json")),
    ).resolves.toEqual({ version: 1, plain: true });
    expect(spa).toHaveBeenCalledTimes(2);
  });

  it("returns undefined when neither file is available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    await expect(
      fetchJsonAsset(new URL("https://example.test/lisbon/cut-buildings.json")),
    ).resolves.toBeUndefined();
  });
});
