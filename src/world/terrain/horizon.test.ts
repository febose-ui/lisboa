import { describe, expect, it } from "vitest";
import type { HeightGrid } from "../../contracts";
import { behindTerrain } from "./horizon";

const eye = { x: 0, y: 3, z: 0 };
const building = { min: { x: 90, y: 0, z: -16 }, max: { x: 110, y: 20, z: 16 } };
const ridge: HeightGrid = {
  bounds: { minX: 10, maxX: 60, minZ: -25, maxZ: 25 },
  columns: 6,
  rows: 6,
  samples: Array.from({ length: 36 }, () => 25),
};

describe("terrain horizon", () => {
  it("culls a whole silhouette behind a continuous terrain row", () => {
    expect(behindTerrain(eye, building, () => ridge)).toBe(true);
    expect(behindTerrain({ ...eye, y: 36 }, building, () => ridge)).toBe(false);
  });

  it("leaves a silhouette visible when the height or the mapped extent is uncertain", () => {
    const gap = { ...ridge, samples: ridge.samples.map((h, i) => (i >= 12 && i < 18 ? null : h)) };
    expect(behindTerrain(eye, building, () => gap)).toBe(false);
    expect(behindTerrain(eye, { ...building, max: { ...building.max, z: 130 } }, () => ridge)).toBe(
      false,
    );
  });
});
