import { afterEach, describe, expect, it, vi } from "vitest";
import { loadCutBuildings } from "./lisbon-cut-buildings";

const payload = {
  version: 1,
  buildings: {
    "way/1": [
      [10.5, 22.25, 5],
      [200, 100, 300, 100, 300, 200, 200, 200],
      [220, 120, 280, 120, 280, 180, 220, 180],
    ],
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("cut-building lookup", () => {
  it("reads the shared ground, storeys, outer ring and courtyard holes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => payload,
      })),
    );
    const lookup = await loadCutBuildings(new URL("https://example.test/lisbon/manifest.json"));
    expect(lookup).toBeDefined();
    const entry = lookup!("way/1");
    expect(entry?.ground).toEqual([10.5, 22.25]);
    expect(entry?.storeys).toBe(5);
    expect(entry?.footprint.outer).toEqual([
      { x: 200, z: 100 },
      { x: 300, z: 100 },
      { x: 300, z: 200 },
      { x: 200, z: 200 },
    ]);
    expect(entry?.footprint.holes).toEqual([
      [
        { x: 220, z: 120 },
        { x: 280, z: 120 },
        { x: 280, z: 180 },
        { x: 220, z: 180 },
      ],
    ]);
    expect(lookup!("way/2")).toBeUndefined();
  });

  it("stays absent when the file is missing or the wrong version", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        headers: new Headers({ "content-type": "text/plain" }),
      })),
    );
    expect(
      await loadCutBuildings(new URL("https://example.test/lisbon/manifest.json")),
    ).toBeUndefined();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ ...payload, version: 2 }),
      })),
    );
    expect(
      await loadCutBuildings(new URL("https://example.test/lisbon/manifest.json")),
    ).toBeUndefined();
  });
});
