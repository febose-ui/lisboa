import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import type { LisboaPerfApi } from "./overlay";

it("counts submissions on a high-refresh screen and labels retained menus separately", () => {
  const window = { location: { search: "" }, addEventListener() {} } as unknown as {
    LisboaPerf: LisboaPerfApi;
  };
  const gl = {
    canvas: { width: 2048, height: 1152, dataset: {} as Record<string, string> },
    drawArrays: (() => {}) as (...args: number[]) => void,
  };
  const canvas = { getContext: () => gl };
  let tick!: (t: number) => void;
  runInNewContext(readFileSync(new URL("./overlay.js", import.meta.url), "utf8"), {
    window,
    document: {
      querySelector: (selector: string) => (selector.includes("canvas") ? canvas : null),
    },
    performance: { now: () => 1 },
    URLSearchParams,
    setTimeout() {},
    requestAnimationFrame: (fn: typeof tick) => {
      tick = fn;
    },
  });
  const api = window.LisboaPerf;
  api.start({ panel: false });
  api.reset();
  for (let i = 1; i <= 130; i++) {
    if (i === 70) gl.canvas.width = 1920;
    if (i === 90) gl.canvas.dataset = { sceneWidth: "1728", sceneHeight: "1036" };
    if (i >= 10 && i % 2 === 0) {
      gl.drawArrays(4, 0, 6);
      gl.drawArrays(4, 0, 3);
    }
    tick((i * 1000) / 120);
  }
  expect(api.snapshot()).toMatchObject({
    frameSource: "webgl",
    frames: 60,
    bufferChanges: [
      { frame: 0, width: 2048, height: 1152 },
      { frame: 29, width: 1920, height: 1152 },
      { frame: 39, width: 1728, height: 1036 },
    ],
    drawCallsPerFrame: 2,
    trianglesPerFrame: 3,
  });
  expect(api.snapshot().fps).toBeCloseTo(60);
  gl.drawArrays(4, 0, 3);
  api.reset();
  tick(2000);
  tick(2020);
  expect(api.snapshot().bufferChanges).toHaveLength(1);
  expect(api.snapshot()).toMatchObject({ frameSource: "refresh", frames: 1, drawCallsPerFrame: 0 });
});
