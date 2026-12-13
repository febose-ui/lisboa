import { describe, expect, it } from "vitest";
import { chunkVisibilityBox } from "./chunk-visibility";

describe("chunkVisibilityBox", () => {
  it("conservatively covers tile geometry, tall objects and small edge overhangs", () => {
    const box = chunkVisibilityBox({ minX: 10, maxX: 260, minZ: -40, maxZ: 210 });
    expect(box.min.toArray()).toEqual([7, -80, -43]);
    expect(box.max.toArray()).toEqual([263, 260, 213]);
  });
});
