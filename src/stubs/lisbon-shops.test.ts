import { describe, expect, it } from "vitest";
import { TRADES } from "../world/buildings";
import { SHOP_COUNT, SHOP_ROWS } from "./lisbon-shops";

describe("shop atlas indexing", () => {
  it("lets unmapped shopfronts use every painted trade", () => {
    expect(SHOP_COUNT).toBe(TRADES.length);
    expect(SHOP_ROWS * 4).toBe(TRADES.length);
    expect(SHOP_COUNT).toBeGreaterThan(16);
  });
});
