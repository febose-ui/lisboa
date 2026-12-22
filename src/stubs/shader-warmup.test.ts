import { Object3D, PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { describe, expect, it, vi } from "vitest";
import { createShaderWarmup } from "./shader-warmup";

function setup() {
  const programs: { usedTimes: number }[] = [];
  const pending: number[] = [];
  const renderer = {
    info: { programs },
    getRenderTarget: () => null,
    setRenderTarget: vi.fn(),
    compileAsync: vi.fn(() => {
      for (const usedTimes of pending.splice(0)) programs.push({ usedTimes });
      return Promise.resolve();
    }),
  };
  const warmup = createShaderWarmup(
    renderer as unknown as WebGLRenderer,
    new Scene(),
    new PerspectiveCamera(),
    () => null,
  );
  return { programs, pending, warmup };
}

describe("shader warm-up", () => {
  it("holds each program once, so the last material to leave cannot delete it", () => {
    const { programs, warmup } = setup();
    programs.push({ usedTimes: 1 });
    expect(warmup.keep()).toBe(true);
    expect(warmup.keep()).toBe(false);
    programs.push({ usedTimes: 3 });
    warmup.keep();
    expect(programs.map(({ usedTimes }) => usedTimes)).toEqual([2, 4]);
  });

  it("asks a tile to wait only when it brings a new shader", async () => {
    const { pending, warmup } = setup();
    pending.push(1);
    const first = warmup.compile(new Object3D());
    expect(first).toBeInstanceOf(Promise);
    await first;
    expect(warmup.compile(new Object3D())).toBeUndefined();
  });
});
