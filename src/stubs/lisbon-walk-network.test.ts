import { describe, expect, it } from "vitest";
import type { TerrainSampler, WorldChunk } from "../contracts";
import { walkNetwork } from "./lisbon-walk-network";

const terrain: TerrainSampler = {
  getHeightAt: () => 1,
  raycastGround: () => undefined,
};

function chunkWithPath(id: string): WorldChunk {
  return {
    id: "0,0",
    bounds: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
    lod: 0,
    terrain: { heights: new Float32Array(), size: 0, minX: 0, minZ: 0, cell: 1 },
    roads: [
      {
        id,
        from: "a",
        to: "b",
        points: [
          { x: -20, y: 1, z: 0 },
          { x: 20, y: 1, z: 0 },
        ],
        class: "path",
        lanes: 0,
        oneway: "both",
        speedKph: 5,
        layer: 0,
        bridge: false,
        tunnel: false,
      },
    ],
    buildings: [],
    props: [],
    landuse: [],
    water: [],
    navData: { nodes: [], links: [] },
  } as unknown as WorldChunk;
}

describe("walkNetwork promenades", () => {
  it("marks a ground-level footpath beside water as a promenade", () => {
    const network = walkNetwork(chunkWithPath("river-path"), terrain, new Map(), (x) => x > 8);
    expect(network.promenade.length).toBeGreaterThan(4);
    expect(network.promenade.every((point) => Math.abs(point.z) < 0.1)).toBe(true);
  });

  it("leaves an inland park path out of the promenade set", () => {
    const network = walkNetwork(chunkWithPath("park-path"), terrain, new Map(), (x) => x > 80);
    expect(network.promenade).toHaveLength(0);
    expect(network.navData.links.length).toBeGreaterThan(0);
  });

  it("does not treat bridges as ordinary waterfront walking paths", () => {
    const chunk = chunkWithPath("bridge-path");
    chunk.roads.forEach((road) => {
      Object.assign(road, { bridge: true, layer: 1 });
    });
    const network = walkNetwork(chunk, terrain, new Map(), (x) => x > 8);
    expect(network.promenade).toHaveLength(0);
  });
});
