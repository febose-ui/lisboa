import { describe, expect, it } from "vitest";
import { gatedPopEvents, lodSwitchCounts, popEvents, regionTiles } from "./lod-pop-math.mjs";
import { projectBox } from "../../src/rendering/lod-events";

/** One 1×1 tile trace (region "all") from a luma series. */
const series = (values: number[]) => ({ columns: 1, rows: 1, frames: values.map((v) => [v]) });

describe("LOD pop metric", () => {
  it("ignores smooth ramps from camera motion", () => {
    const ramp = Array.from({ length: 40 }, (_, t) => 60 + t * 3);
    expect(popEvents(series(ramp), { region: "all" })).toEqual([]);
  });

  it("flags a one-frame step that neighbours do not share", () => {
    const values = [...Array(10).fill(100), ...Array(10).fill(112)];
    const events = popEvents(series(values), { region: "all" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ frame: 10, relative: 0.12 });
  });

  it("does not flag a step under the threshold or a dithered fade", () => {
    expect(
      popEvents(series([...Array(10).fill(100), ...Array(10).fill(106)]), { region: "all" }),
    ).toEqual([]);
    const fade = Array.from({ length: 40 }, (_, t) => 100 + Math.min(Math.max(t - 10, 0), 12));
    expect(popEvents(series(fade), { region: "all" })).toEqual([]);
  });

  it("keeps the distant band of the screen", () => {
    const tiles = regionTiles(20, 10);
    expect(tiles.length).toBeGreaterThan(0);
    for (const k of tiles) {
      expect(k % 20).toBeGreaterThanOrEqual(3);
      expect(Math.floor(k / 20)).toBeLessThanOrEqual(5);
    }
  });
});

describe("LOD-gated pops", () => {
  // 2 × 1 tiles of 64 px; tile 1 jumps at frame 10, tile 0 at frame 20.
  const frames = Array.from({ length: 30 }, (_, t) => [t >= 20 ? 140 : 100, t >= 10 ? 140 : 100]);
  const trace = { columns: 2, rows: 1, tile: 64, frames, lod: [] as (string | number)[][] };

  it("only judges tiles and frames that a switch touched", () => {
    trace.lod = [[10, "tree", 70, 0, 120, 64]];
    const events = gatedPopEvents(trace);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ frame: 10, tile: 1, kind: "tree" });
    trace.lod = [[12, "tree", 70, 0, 120, 64]];
    expect(gatedPopEvents(trace)).toEqual([]);
    trace.lod = [
      [10, "chunk-load", 0, 0, 60, 64],
      [10, "cull", 0, 0, 30, 64],
    ];
    expect(gatedPopEvents(trace)).toEqual([]);
    expect(lodSwitchCounts(trace)).toEqual({ "chunk-load": 1, cull: 1 });
  });

  it("projects a world box to a top-left pixel rectangle", () => {
    // Identity view-projection: world x, y are already clip coordinates, w = 1.
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const box = { kind: "tree", min: [-0.5, 0, 0] as const, max: [0.5, 0.5, 0] as const };
    expect(projectBox(identity, box, 200, 100)).toEqual([50, 25, 150, 50]);
    const away = { kind: "tree", min: [2, 2, 0] as const, max: [3, 3, 0] as const };
    expect(projectBox(identity, away, 200, 100)).toBeUndefined();
  });
});
