import { describe, expect, it } from "vitest";
import { createStreetGround, type StreetDecks } from "./street-ground";

const terrain = {
  getHeightAt: (x: number) => (x > 100 ? undefined : 10),
  raycastGround: () => undefined,
};
/** Level decks at these heights, answering as the physics world does. */
const decks = (...heights: number[]): StreetDecks => ({
  deckSupport(_x, _z, feetY, drop = 2) {
    const reached = heights.filter((h) => h <= feetY + 0.45 && h >= feetY - drop);
    return reached.length ? { height: Math.max(...reached) } : undefined;
  },
  deckCount: () => heights.length,
});

describe("street ground", () => {
  it("rises to a graded street that stands above the terrain", () => {
    expect(createStreetGround(terrain, decks(12.11)).getHeightAt(0, 0)).toBeCloseTo(12.11);
    expect(createStreetGround(terrain, decks(10.2, 11.4)).getHeightAt(0, 0)).toBeCloseTo(11.4);
  });
  it("stays on the terrain under a bridge, beside a street and without physics", () => {
    expect(createStreetGround(terrain, decks(14.6)).getHeightAt(0, 0)).toBe(10);
    expect(createStreetGround(terrain, decks(9.8)).getHeightAt(0, 0)).toBe(10);
    expect(createStreetGround(terrain).getHeightAt(0, 0)).toBe(10);
  });
  it("reports unloaded ground as missing", () => {
    expect(createStreetGround(terrain, decks(12)).getHeightAt(200, 0)).toBeUndefined();
  });
});
