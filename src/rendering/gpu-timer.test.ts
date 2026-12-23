import { expect, it, vi } from "vitest";
import { GpuTimer, exclusiveGpuTiming, gpuStatistics, rendererName } from "./gpu-timer";

function device(exclusive = true) {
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
  return {
    gl,
    state,
    timer: new GpuTimer(gl as unknown as WebGL2RenderingContext, 3, 2, exclusive),
  };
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

it("distrusts inclusive Metal spans for budget control but keeps them for profiling", () => {
  expect(
    exclusiveGpuTiming("ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)"),
  ).toBe(false);
  expect(exclusiveGpuTiming("ANGLE (NVIDIA, Vulkan 1.3 NVIDIA GeForce RTX 4070)")).toBe(true);
  expect(exclusiveGpuTiming("")).toBe(true);
  for (const exclusive of [true, false]) {
    const { timer, state } = device(exclusive);
    timer.beginFrame(true);
    timer.switchTo("opaque");
    timer.endFrame();
    state.available = true;
    timer.beginFrame(true);
    expect(timer.recentFrameMs()).toBe(1.25);
    expect(timer.budgetFrameMs()).toBe(exclusive ? 1.25 : null);
    expect(timer.snapshot().exclusive).toBe(exclusive);
  }
});

it("reads the unmasked renderer and tolerates its absence", () => {
  const gl = (info: object | null, value: unknown) =>
    ({ getExtension: () => info, getParameter: () => value }) as unknown as WebGL2RenderingContext;
  expect(rendererName(gl({ UNMASKED_RENDERER_WEBGL: 7 }, "ANGLE Metal"))).toBe("ANGLE Metal");
  expect(rendererName(gl(null, "x"))).toBe("");
  expect(
    rendererName({
      getExtension: () => {
        throw Error("lost");
      },
      getParameter: () => "",
    } as unknown as WebGL2RenderingContext),
  ).toBe("");
});
