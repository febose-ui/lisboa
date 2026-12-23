import { expect, it } from "vitest";
import { PerspectiveCamera, Scene, WebGLRenderTarget, type WebGLRenderer } from "three";
import {
  ProgramRegistry,
  compileSceneTarget,
  inspectPrograms,
  recordWarmPrograms,
} from "./program-registry";

it("detects new variants and relinks at constant program count, and resets per warm-up", () => {
  const registry = new ProgramRegistry();
  const first = { id: 1, name: "stone", cacheKey: "a" };
  const next = { id: 2, name: "sky", cacheKey: "b" };
  registry.seal([first]);
  expect(registry.inspect([first])).toEqual({ warmed: 1, late: [] });
  expect(registry.inspect([next]).late).toEqual(["new sky"]);
  expect(registry.inspect([next, { ...first, id: 3 }]).late).toEqual(["new sky", "relinked stone"]);
  registry.seal([next]);
  expect(registry.inspect([next]).late).toEqual([]);
});

it("restores the original binding before completion and on synchronous errors", async () => {
  const target = new WebGLRenderTarget(),
    original = new WebGLRenderTarget();
  let current = original,
    fail = false;
  const renderer = {
    info: { programs: [] },
    getRenderTarget: () => current,
    setRenderTarget: (t: WebGLRenderTarget) => (current = t),
    compileAsync: () => {
      expect(current).toBe(target);
      if (fail) throw Error("compile");
      return Promise.resolve();
    },
  } as unknown as WebGLRenderer;
  const compile = () => compileSceneTarget(renderer, new Scene(), new PerspectiveCamera(), target);
  const waiting = compile();
  expect(current).toBe(original);
  await waiting;
  expect(inspectPrograms(renderer)).toBeUndefined();
  recordWarmPrograms(renderer);
  expect(inspectPrograms(renderer)).toEqual({ warmed: 0, late: [] });
  fail = true;
  expect(compile).toThrow("compile");
  expect(current).toBe(original);
});
