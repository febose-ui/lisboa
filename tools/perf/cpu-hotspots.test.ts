import { expect, it } from "vitest";
import { hotspots } from "./cpu-hotspots.mjs";

it("splits self and inclusive time across the call tree", () => {
  const frame = (functionName: string, lineNumber: number) => ({
    functionName,
    url: "http://x/assets/index.js",
    lineNumber,
  });
  const profile = {
    nodes: [
      { id: 1, callFrame: frame("(root)", 0), children: [2] },
      { id: 2, callFrame: frame("render", 9), children: [3] },
      { id: 3, callFrame: frame("draw", 19), children: [] },
    ],
    samples: [3, 3, 2, 3],
    timeDeltas: [0, 1000, 1000, 1000],
  };
  const { totalMs, rows } = hotspots(profile);
  expect(totalMs).toBeCloseTo(4, 6);
  const draw = rows.find((row) => row.name.startsWith("draw"))!;
  const render = rows.find((row) => row.name.startsWith("render"))!;
  expect(draw.selfMs).toBeCloseTo(3, 6);
  expect(render.selfMs).toBeCloseTo(1, 6);
  expect(render.totalMs).toBeCloseTo(4, 6);
  expect(draw.name).toBe("draw index.js:20");
});
