import { describe, expect, it } from "vitest";
import { createRiverRescue } from "./shoreline";

const isWater = (point: { readonly z: number }) => point.z >= 10;

describe("river rescue", () => {
  it("returns the earliest dry ground of the window so the rescue lands off the edge", () => {
    const rescue = createRiverRescue(isWater);
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 5, y: 0, z: 5 };
    rescue.update(1, a, 0.2);
    rescue.update(1, b, 0.4);
    const wet = { x: 5, y: 0, z: 20 };
    expect(rescue.update(1, wet, 0)).toBeUndefined();
    expect(rescue.update(1, wet, 0)).toEqual({ position: { ...a }, heading: 0.2 });
  });

  it("ignores airborne positions over the river, so a jump cannot refill the marks", () => {
    const rescue = createRiverRescue(isWater);
    const shore = { x: 0, y: 0, z: 0 };
    rescue.update(1, shore, 0);
    // A car flying off a bridge is high above the water but has no wheel contact.
    for (let second = 0; second < 4; second += 1) {
      rescue.update(1, { x: second * 3, y: 6, z: 20 }, 0, false);
    }
    const wet = { x: 9, y: 0.2, z: 20 };
    expect(rescue.update(1, wet, 0, false)).toBeUndefined();
    expect(rescue.update(1, wet, 0, false)).toEqual({ position: { ...shore }, heading: 0 });
  });

  it("does not rescue without a dry mark and forgets marks on reset", () => {
    const rescue = createRiverRescue(isWater);
    const wet = { x: 0, y: 0.2, z: 20 };
    expect(rescue.update(1, wet, 0)).toBeUndefined();
    expect(rescue.update(1, wet, 0)).toBeUndefined();
    rescue.update(1, { x: 0, y: 0, z: 0 }, 0);
    rescue.reset();
    expect(rescue.update(1, wet, 0)).toBeUndefined();
    expect(rescue.update(1, wet, 0)).toBeUndefined();
  });
});
