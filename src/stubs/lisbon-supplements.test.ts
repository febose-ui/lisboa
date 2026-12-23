import { describe, expect, it } from "vitest";
import type { ChunkId } from "../contracts";
import { isRoadworksDeck } from "../world/terrain/roadworks";
import {
  decodeCutBuildings,
  decodeCutStreets,
  decodeTileMargins,
  encodeCutBuildings,
  encodeCutStreets,
  encodeTileMargins,
} from "./lisbon-supplements";

describe("binary world supplements", () => {
  it("round-trips cut buildings with holes and storeys", () => {
    const data = {
      version: 1,
      buildings: {
        "way/1": [
          [10.5, 22.25, 5],
          [200, 100, 300, 100, 300, 200, 200, 200],
          [220, 120, 280, 120, 280, 180, 220, 180],
        ],
        "way/2": [
          [-4.99, 259.55],
          [-9894.27, -8079.639, 1569.852, 3065.188],
        ],
      },
    } as const;
    const lookup = decodeCutBuildings(encodeCutBuildings(data));
    expect(lookup).toBeDefined();
    expect(lookup!("way/1")).toEqual({
      ground: [10.5, 22.25],
      storeys: 5,
      footprint: {
        outer: [
          { x: 200, z: 100 },
          { x: 300, z: 100 },
          { x: 300, z: 200 },
          { x: 200, z: 200 },
        ],
        holes: [
          [
            { x: 220, z: 120 },
            { x: 280, z: 120 },
            { x: 280, z: 180 },
            { x: 220, z: 180 },
          ],
        ],
      },
    });
    expect(lookup!("way/2")).toEqual({
      ground: [-4.99, 259.55],
      footprint: {
        outer: [
          { x: -9894.27, z: -8079.639 },
          { x: 1569.852, z: 3065.188 },
        ],
        holes: [],
      },
    });
    expect(lookup!("way/3")).toBeUndefined();
  });

  it("round-trips tile margins in tile-local decimetres", () => {
    const data = {
      version: 1,
      tiles: {
        "-40,-32": [
          [[1547, -2, 1562, 0]],
          [
            ["tertiary", 2497, 0, 2500, -5],
            ["motorway", 2934, 154, 2500, 935],
          ],
        ],
      },
    } as const;
    const lookup = decodeTileMargins(encodeTileMargins(data));
    expect(lookup).toBeDefined();
    expect(lookup!("-40,-32" as ChunkId)).toEqual({
      buildings: [{ minX: -10000 + 154.7, minZ: -8000 - 0.2, maxX: -10000 + 156.2, maxZ: -8000 }],
      roads: [
        {
          class: "tertiary",
          points: [
            { x: -10000 + 249.7, z: -8000 },
            { x: -10000 + 250, z: -8000 - 0.5 },
          ],
        },
        {
          class: "motorway",
          points: [
            { x: -10000 + 293.4, z: -8000 + 15.4 },
            { x: -10000 + 250, z: -8000 + 93.5 },
          ],
        },
      ],
    });
    expect(lookup!("0,0" as ChunkId)).toBeUndefined();
  });

  it("round-trips cut streets and marks roadworks decks", () => {
    const data = {
      version: 1,
      edges: [
        [
          "way/1#0.0",
          "n:node/1@0",
          "n:node/2@0",
          "residential",
          2,
          "both",
          30,
          0,
          0,
          [1.25, 2.5, -3.75, 4.5, 5.25, -6.75],
        ],
        [
          "ramp:way/2#0.0",
          "n:node/2@1",
          "n:node/3@1",
          "primary",
          1,
          "forward",
          50,
          1,
          2,
          [10, 11, 12, 13, 14, 15],
        ],
      ],
      tiles: { "-1,2": [0, 1], "0,2": [1] },
    } as const;
    const lookup = decodeCutStreets(encodeCutStreets(data));
    expect(lookup).toBeDefined();
    const first = lookup!("-1,2" as ChunkId);
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({
      id: "way/1#0.0",
      from: "n:node/1@0",
      to: "n:node/2@0",
      class: "residential",
      lanes: 2,
      oneway: "both",
      speedKph: 30,
      layer: 0,
      bridge: false,
      tunnel: false,
      points: [
        { x: 1.25, y: 2.5, z: -3.75 },
        { x: 4.5, y: 5.25, z: -6.75 },
      ],
    });
    expect(first[1]).toMatchObject({ id: "ramp:way/2#0.0", bridge: false, layer: 1 });
    expect(isRoadworksDeck(first[1]!)).toBe(true);
    expect(isRoadworksDeck(first[0]!)).toBe(false);
    expect(lookup!("0,2" as ChunkId)).toHaveLength(1);
    expect(lookup!("9,9" as ChunkId)).toEqual([]);
  });

  it("rejects unknown magic and versions", () => {
    expect(decodeCutBuildings(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(decodeTileMargins(new Uint8Array([1, 2, 3]))).toBeUndefined();
    const bytes = encodeCutBuildings({ version: 1, buildings: {} });
    bytes[4] = 2;
    expect(decodeCutBuildings(bytes)).toBeUndefined();
  });
});
