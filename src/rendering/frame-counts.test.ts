import type { WebGLRenderer } from "three";
import { expect, it } from "vitest";
import { beginRenderFrame, markSceneComplete, framePasses } from "./frame-counts";
it("splits the complete frame and clears the boundary for direct rendering", () => {
  const render = { calls: 1, triangles: 1 };
  const renderer = {
    info: {
      render,
      autoReset: true,
      reset() {
        render.calls = render.triangles = 0;
      },
    },
  } as unknown as WebGLRenderer;
  beginRenderFrame(renderer);
  expect(renderer.info.autoReset).toBe(false);
  render.calls += 201;
  render.triangles += 50000;
  markSceneComplete(renderer);
  render.calls += 7;
  render.triangles += 8;
  expect(framePasses(renderer)).toEqual({
    scene: { calls: 201, triangles: 50000 },
    post: { calls: 7, triangles: 8 },
  });
  beginRenderFrame(renderer);
  render.calls++;
  expect(framePasses(renderer)).toEqual({
    scene: { calls: 1, triangles: 0 },
    post: { calls: 0, triangles: 0 },
  });
});
