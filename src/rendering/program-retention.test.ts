import type { WebGLRenderer } from "three";
import { expect, it } from "vitest";
import { createProgramRetention } from "./program-retention";

function programCache() {
  const programs: { cacheKey: string; usedTimes: number }[] = [];
  let links = 0;
  return {
    renderer: { info: { programs } } as unknown as WebGLRenderer,
    get links() {
      return links;
    },
    acquire(cacheKey: string) {
      let program = programs.find((p) => p.cacheKey === cacheKey);
      if (program) program.usedTimes++;
      else {
        links++;
        programs.push((program = { cacheKey, usedTimes: 1 }));
      }
      return program;
    },
    release(program: { usedTimes: number }) {
      if (--program.usedTimes === 0) programs.splice(programs.indexOf(program as never), 1);
    },
  };
}

it("links a returning variant once, however often its last user leaves", () => {
  const cache = programCache();
  const retention = createProgramRetention(cache.renderer);
  for (let visit = 0; visit < 5; visit++) {
    const program = cache.acquire("van-glass");
    retention.update();
    retention.update();
    cache.release(program);
  }
  expect(cache.links).toBe(1);
  expect(retention.count).toBe(1);
});

it("stops holding at the limit so unused variants still go", () => {
  const cache = programCache();
  const retention = createProgramRetention(cache.renderer, 2);
  for (let i = 0; i < 5; i++) {
    const program = cache.acquire("variant-" + i);
    retention.update();
    cache.release(program);
  }
  expect(cache.renderer.info.programs).toHaveLength(2);
});
