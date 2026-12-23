import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkBounds, type GeoArea, type RoadEdge, type WorldChunk } from "../contracts";
import { addPracaPaving, loadPracaPaving, pracaRoadMeshes } from "./lisbon-plaza";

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

  it("hides embedded footpath ribbons without removing the mapped paths from the tile", () => {
    const walk: RoadEdge = {
      id: "walk",
      from: "a",
      to: "b",
      points: [
        { x: 2, y: 0, z: 2 },
        { x: 18, y: 0, z: 18 },
      ],
      class: "path",
      lanes: 0,
      oneway: "both",
      speedKph: 5,
      layer: 0,
      bridge: false,
      tunnel: false,
    };
    const elevated = { ...walk, id: "bridge", bridge: true };
    const street = { ...walk, id: "street", class: "tertiary" as const };
    const source = addPracaPaving({ ...chunk(0, 0), roads: [walk, elevated, street] }, plaza);
    expect(pracaRoadMeshes(source, plaza).roads).toEqual([elevated, street]);
    expect(source.roads).toEqual([walk, elevated, street]);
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
