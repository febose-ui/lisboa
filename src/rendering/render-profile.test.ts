import { expect, it } from "vitest";
import type { WebGLRenderer } from "three";
import { RenderProfile } from "./render-profile";

it("keeps the delayed interval after a fenced sample out of adaptive scaling", async () => {
  const renderer = {
    getContext: () => ({ getExtension: () => null }),
    shadowMap: {},
  } as unknown as WebGLRenderer;
  const profile = new RenderProfile(renderer, { finish() {} });
  expect(profile.profilingStall).toBe(false);
  const reading = profile.measureFenced(2);
  for (let frame = 0; frame < 2; frame++) {
    expect(profile.profilingStall).toBe(true);
    profile.begin();
    profile.end();
  }
  expect((await reading).frames).toBe(2);
  expect(profile.profilingStall).toBe(true);
  profile.begin();
  profile.end();
  expect(profile.profilingStall).toBe(false);
  profile.dispose();
});
