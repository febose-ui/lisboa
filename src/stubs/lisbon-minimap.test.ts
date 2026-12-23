import { describe, expect, it, vi } from "vitest";
import type { GeoArea, WorldChunk } from "../contracts";
import { makeArea, makeChunk, makeRoad } from "../world/terrain/test-helpers";
import { chunkBounds } from "../contracts";
import {
  createMinimapTiles,
  MINIMAP_COLOURS,
  minimapAreaFill,
  paintMinimapTile,
} from "./lisbon-minimap";

/** Records the colour of every fill and stroke a tile paints. */
function recorder() {
  const fills: string[] = [];
  const strokes: { colour: string; width: number }[] = [];
  const context = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineJoin: "",
    lineCap: "",
    fillRect() {
      fills.push(String(this.fillStyle));
    },
    fill() {
      fills.push(String(this.fillStyle));
    },
    stroke() {
      strokes.push({ colour: String(this.strokeStyle), width: this.lineWidth });
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
  };
  return { context: context as unknown as CanvasRenderingContext2D, fills, strokes };
}

describe("Lisbon minimap tiles (R7 C7)", () => {
  it("classifies water, green space, squares and rail", () => {
    expect(minimapAreaFill({ natural: "water" })).toBe("water");
    expect(minimapAreaFill({ leisure: "park" })).toBe("green");
    expect(minimapAreaFill({ landuse: "cemetery" })).toBe("green");
    expect(minimapAreaFill({ place: "square", surface: "sett" })).toBe("square");
    expect(minimapAreaFill({ highway: "pedestrian", area: "yes" })).toBe("square");
    expect(minimapAreaFill({ landuse: "railway" })).toBe("rail");
    expect(minimapAreaFill({ landuse: "residential" })).toBeUndefined();
  });

  it("paints ground, areas, buildings and streets at their class colour", () => {
    const building: GeoArea = makeArea("b", { building: "yes" }, 20, 20, 60, 60);
    const chunk: WorldChunk = {
      ...makeChunk(
        "0,0",
        { bounds: chunkBounds(0, 0), columns: 2, rows: 2, samples: [0, 0, 0, 0] },
        {
          roads: [
            makeRoad(
              "avenue",
              [
                { x: 0, z: 100 },
                { x: 250, z: 100 },
              ],
              "primary",
            ),
            makeRoad("lane", [
              { x: 100, z: 0 },
              { x: 100, z: 250 },
            ]),
          ],
          landuse: [makeArea("park", { leisure: "park" }, 150, 150, 240, 240)],
          buildings: [building],
        },
      ),
      water: [makeArea("tejo", { natural: "water" }, 0, 200, 250, 250)],
    };
    const { context, fills, strokes } = recorder();
    paintMinimapTile(context, chunk);
    expect(fills[0]).toBe(MINIMAP_COLOURS.ground);
    expect(fills).toContain(MINIMAP_COLOURS.green);
    expect(fills).toContain(MINIMAP_COLOURS.water);
    expect(fills).toContain(MINIMAP_COLOURS.building);
    const avenue = strokes.find(({ colour }) => colour === MINIMAP_COLOURS.main);
    const lane = strokes.find(({ colour }) => colour === MINIMAP_COLOURS.street);
    expect(avenue).toBeDefined();
    expect(lane).toBeDefined();
    // Main roads draw wider than residential streets, and after them.
    expect(avenue!.width).toBeGreaterThan(lane!.width);
    expect(strokes.indexOf(avenue!)).toBeGreaterThan(strokes.indexOf(lane!));
  });
});

it("continues the offshore fill past the radar rim without increasing the tile allocation", () => {
  const tile = recorder().context;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => Object.assign(tile, { scale: vi.fn(), translate: vi.fn() }),
  };
  const ctx = Object.assign(recorder().context, { fillRect: vi.fn(), drawImage: vi.fn() });
  const chunk: WorldChunk = {
    ...makeChunk("5,6", { bounds: chunkBounds(5, 6), columns: 2, rows: 2, samples: [0, 0, 0, 0] }),
    water: [makeArea("relation/22661194", { natural: "water" }, 1250, 1500, 1470, 1750)],
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  try {
    const radar = createMinimapTiles(() => [chunk]);
    for (let i = 0; i < 2; i++) radar.draw(ctx, { x: 1430, z: 1700 }, 120);
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(300);
    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
    expect(ctx.fillStyle).toBe(MINIMAP_COLOURS.water);
    expect(ctx.fillRect).toHaveBeenCalledWith(1250, 1500, 970, 250);
    expect(ctx.drawImage).toHaveBeenCalledWith(canvas, 1250, 1500, 250, 250);
  } finally {
    vi.unstubAllGlobals();
  }
});
