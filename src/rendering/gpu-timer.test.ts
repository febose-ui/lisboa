import { expect, it, vi } from "vitest";
import { GpuTimer, gpuStatistics } from "./gpu-timer";

function device() {
  const state = { available: false, disjoint: false };
  const gl = {
    getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }),
    getParameter: () => state.disjoint,
    createQuery: vi.fn(() => ({})),
    deleteQuery: vi.fn(),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    QUERY_RESULT: 3,
    QUERY_RESULT_AVAILABLE: 4,
    getQueryParameter: vi.fn((_: unknown, key: number) => {
      if (key === 4) return state.available;
      if (!state.available) throw Error("blocking read");
      return 1250000;
    }),
  };
  return { gl, state, timer: new GpuTimer(gl as unknown as WebGL2RenderingContext, 3, 2) };
}
it("averages intermittent passes over complete frames", () => {
  expect(gpuStatistics([{ shadow: 2, scene: 4 }, { scene: 6 }, { frame: 5 }])).toEqual({
    frames: 2,
    passes: { shadow: 1, scene: 5 },
    totalFrames: 1,
    totalMs: 5,
  });
  expect(gpuStatistics([]).totalMs).toBeNull();
});
it("polls asynchronously, merges repeated intervals and recycles queries", () => {
  const { timer, state, gl } = device();
  timer.beginFrame();
  timer.switchTo("opaque");
  timer.switchTo("opaque");
  timer.switchTo("water");
  timer.switchTo("opaque");
  timer.endFrame();
  timer.beginFrame();
  expect(timer.snapshot().status).toBe("pending");
  state.available = true;
  timer.beginFrame();
  expect(timer.snapshot().passes).toEqual({ opaque: 2.5, water: 1.25 });
  timer.switchTo("grade");
  timer.endFrame();
  expect(gl.createQuery).toHaveBeenCalledTimes(3);
  expect(gl.endQuery).toHaveBeenCalledTimes(4);
  timer.dispose();
  expect(gl.deleteQuery).toHaveBeenCalledTimes(3);
});
it("drops partial frames, pending samples on reset and disjoint results", () => {
  const { timer, state, gl } = device();
  timer.beginFrame();
  for (const name of ["a", "b", "c", "d"]) timer.switchTo(name);
  state.available = true;
  timer.beginFrame();
  expect(timer.snapshot().frames).toBe(0);
  timer.switchTo("a");
  timer.endFrame();
  timer.reset();
  timer.beginFrame();
  expect(timer.snapshot().frames).toBe(0);
  timer.switchTo("b");
  state.disjoint = true;
  timer.beginFrame();
  expect(gl.deleteQuery).toHaveBeenCalledTimes(1);
  expect(timer.snapshot().totalMs).toBeNull();
});
it("reports unavailable without inventing timings", () => {
  const timer = new GpuTimer({ getExtension: () => null } as unknown as WebGL2RenderingContext);
  timer.beginFrame();
  timer.switchTo("opaque");
  timer.endFrame();
  expect(timer.snapshot().status).toBe("unavailable");
});
it("keeps whole frames separate from pass queries", () => {
  const { timer, state, gl } = device();
  timer.beginFrame(true);
  timer.switchTo("opaque");
  timer.switchTo("bloom");
  timer.endFrame();
  expect(gl.beginQuery).toHaveBeenCalledTimes(1);
  state.available = true;
  timer.beginFrame();
  expect(timer.snapshot()).toMatchObject({ totalMs: 1.25, frames: 0, totalFrames: 1, passes: {} });
});
