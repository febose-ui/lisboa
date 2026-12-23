import { describe, expect, it } from "vitest";
import { createSeededRandom } from "./system";

describe("traffic seeded random", () => {
  it("matches canonical mulberry32 and keeps seeds 0 and 1 distinct", () => {
    const zero = createSeededRandom(0);
    expect([zero(), zero(), zero()]).toEqual([
      0.2645847375970334, 0.5636422582902014, 0.4631680033635348,
    ]);
    const one = createSeededRandom(1);
    expect([one(), one(), one()]).toEqual([
      0.5305187217891216, 0.36824705451726913, 0.700482539832592,
    ]);
    expect(createSeededRandom(0)()).not.toBe(createSeededRandom(1)());
  });
});
