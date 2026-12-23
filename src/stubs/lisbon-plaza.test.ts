import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkBounds, type GeoArea, type RoadEdge, type WorldChunk } from "../contracts";
import { encodeRoadworks } from "../world/terrain/roadworks";
import { addPracaPaving, applyRoadworksBeforeLandmarks, loadPracaPaving } from "./lisbon-plaza";
import { prepareLisbonLandmarkChunk } from "./lisbon-landmarks";
import { prepareLandmarkChunk } from "../world/landmarks/lisbon/registry";

const plaza: GeoArea = {
  id: "way/677181958",
  tags: { place: "square", surface: "sett" },
  footprint: {
    outer: [
      { x: -40, z: -30 },
      { x: 40, z: -30 },
      { x: 40, z: 30 },
      { x: -40, z: 30 },
    ],
    holes: [],
  },
};

function chunk(column: number, row: number): WorldChunk {
  const bounds = chunkBounds(column, row);
  return {
    id: `${column},${row}`,
    bounds,
    lod: 0,
    terrain: { mesh: null, heightmap: { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] } },
    roads: [],
    buildings: [],
    props: [],
    water: [],
    landuse: [],
    navData: { nodes: [], links: [] },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Praça do Comércio paving", () => {
  it("adds the same sourced ring to each intersecting tile without changing the chunk", () => {
    const east = chunk(0, 0);
    const west = chunk(-1, 0);
    const pavedEast = addPracaPaving(east, plaza);
    expect(pavedEast.landuse).toEqual([plaza]);
    expect(addPracaPaving(west, plaza).landuse).toEqual([plaza]);
    expect(east.landuse).toEqual([]);
    expect(addPracaPaving(pavedEast, plaza)).toBe(pavedEast);
    expect(addPracaPaving(east, undefined)).toBe(east);
    const distant = chunk(1, 0);
    expect(addPracaPaving(distant, plaza)).toBe(distant);
  });

  it("loads the generated asset alongside the manifest", async () => {
    const fetch = vi.fn(async () => Response.json(plaza));
    vi.stubGlobal("fetch", fetch);
    await expect(
      loadPracaPaving(new URL("https://example.test/preview/lisbon/manifest.json")),
    ).resolves.toEqual(plaza);
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://example.test/preview/lisbon/praca-paving.json"),
    );
  });

  it("allows missing files, SPA fallbacks, and invalid rings", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(
          new Response("<html></html>", { headers: { "content-type": "text/html" } }),
        )
        .mockResolvedValueOnce(Response.json({ ...plaza, footprint: { outer: [], holes: [] } })),
    );
    const manifestUrl = new URL("https://example.test/lisbon/manifest.json");
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(loadPracaPaving(manifestUrl)).resolves.toBeUndefined();
    }
  });
});

describe("roadwork indices before landmark filtering", () => {
  it("keeps a deck on the same road when a bridge edge is removed", async () => {
    const roads = [
      {
        id: "way/1#0",
        class: "primary",
        from: "n3",
        to: "n4",
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 40, y: 0, z: 0 },
        ],
      },
      {
        id: "way/10073105#0",
        class: "trunk",
        from: "n1",
        to: "n2",
        points: [
          { x: 40, y: 9, z: -250 },
          { x: 40, y: 11, z: -210 },
        ],
      },
    ] as unknown as RoadEdge[];
    const bounds = chunkBounds(0, -2);
    const tile: WorldChunk = {
      ...chunk(0, -2),
      bounds,
      terrain: { mesh: null, heightmap: { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] } },
      roads,
    };
    const bytes = encodeRoadworks([
      { id: "0,-2", changes: new Int16Array(4), decks: [{ road: 1, from: 12, to: 17 }] },
    ]);
    const fetch = vi.fn(async (url: URL) => {
      if (String(url).endsWith("praca-paving.json")) return Response.json(plaza);
      if (String(url).endsWith("roadworks.bin"))
        return new Response(new Uint8Array(bytes).buffer, {
          headers: { "content-type": "application/octet-stream" },
        });
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetch);
    await loadPracaPaving(new URL("https://example.test/lisbon/manifest.json"));
    const prepared = prepareLandmarkChunk(prepareLisbonLandmarkChunk(tile));
    expect(prepared.roads).toHaveLength(1);
    expect(prepared.roads[0]!.points.map(({ y }) => y)).toEqual([0, 0]);
    expect(applyRoadworksBeforeLandmarks(prepared)).toBe(prepared);
  });
});
