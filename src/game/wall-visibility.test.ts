import { describe, expect, it } from "vitest";
import { behindWall } from "./wall-visibility";

describe("distant tile occlusion", () => {
  const wall = { x: 0, z: -8, y: 0, nx: 1, nz: 0, height: 8, width: 16 };
  const eye = { x: 4, y: 3, z: 0 };
  const box = { min: { x: -220, y: -4, z: -90 }, max: { x: -110, y: 37, z: 90 } };
  it("accepts only complete coverage from the rendered side", () => {
    expect(behindWall(eye, box, wall)).toBe(true);
    expect(behindWall({ ...eye, x: -1 }, box, wall)).toBe(false);
    expect(behindWall(eye, { ...box, max: { ...box.max, x: 2 } }, wall)).toBe(false);
  });
  it("retains a tile when even one corner peeks out or the camera is overhead", () => {
    expect(behindWall(eye, { ...box, max: { ...box.max, y: 150 } }, wall)).toBe(false);
    expect(behindWall(eye, { ...box, min: { ...box.min, z: -230 } }, wall)).toBe(false);
    expect(behindWall(eye, { ...box, min: { ...box.min, y: -100 } }, wall)).toBe(false);
    expect(behindWall({ ...eye, y: 65 }, box, wall)).toBe(false);
  });
  it("covers both axes of a rotated wall", () => {
    expect(
      behindWall(
        { x: 0, y: 3, z: 4 },
        { min: { x: -90, y: -4, z: -220 }, max: { x: 90, y: 37, z: -110 } },
        { ...wall, x: 8, z: 0, nx: 0, nz: 1 },
      ),
    ).toBe(true);
  });
});
