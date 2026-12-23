import { describe, expect, it } from "vitest";
import { LOADING_TIPS } from "./loading-tips";

describe("loading tips", () => {
  it("provides concise bilingual tips without story spoilers", () => {
    expect(LOADING_TIPS.length).toBeGreaterThanOrEqual(4);
    for (const tip of LOADING_TIPS) {
      expect(tip.en.length).toBeLessThan(100);
      expect(tip.pt.length).toBeLessThan(105);
      expect(tip.en).not.toMatch(/mission|Low Tide/i);
      expect(tip.pt).not.toMatch(/missão|Maré Baixa/i);
    }
  });
});
