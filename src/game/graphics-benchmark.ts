import { GpuTimer } from "../rendering/gpu-timer";
import type { ResolvedPreset } from "./graphics-presets";
import type { GameRuntime } from "./runtime";

export interface GraphicsSample {
  id: ResolvedPreset;
  frameMs: number[];
  gpuMs: number | null;
  submitMs: number[];
}
export function percentile95(values: readonly number[]) {
  if (!values.length || values.some((v) => !Number.isFinite(v) || v < 0)) return Infinity;
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]!;
}
export function chooseMeasuredPreset(samples: readonly GraphicsSample[]): ResolvedPreset {
  for (const id of ["ultra", "high", "medium"] as const) {
    const sample = samples.find((s) => s.id === id);
    if (!sample || sample.frameMs.length < 12) continue;
    // Vsync imposes a 16.67 ms floor. Require spare capacity in work time.
    if (
      percentile95(sample.frameMs) <= 16.8 &&
      percentile95(sample.submitMs) <= 16.8 * 0.8 &&
      (sample.gpuMs === null || (sample.gpuMs > 0 && sample.gpuMs <= 16.8 * 0.8))
    )
      return id;
  }
  return "low";
}

const tick = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
export async function benchmarkGraphics(
  runtime: GameRuntime,
  select: (id: ResolvedPreset) => void,
  render: () => void,
) {
  const { camera, renderer, spawn } = runtime;
  const initialPosition = camera.position.clone();
  const initialRotation = camera.quaternion.clone();
  const samples: GraphicsSample[] = [];
  // Profiling mode owns the device query target. Never nest elapsed queries.
  const gpu = runtime.search.has("profile")
    ? undefined
    : new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
  try {
    for (const id of ["low", "medium", "high", "ultra"] as const) {
      select(id);
      const frameMs: number[] = [],
        submitMs: number[] = [];
      const start = await tick();
      let prior = start;
      gpu?.reset();
      while (prior - start < 950) {
        const time = await tick();
        const progress = (time - start) / 950;
        camera.position.set(
          spawn.x + 30 - progress * 25,
          spawn.y + 12 - progress * 6,
          spawn.z + 52 - progress * 24,
        );
        camera.lookAt(spawn.x, spawn.y + 5, spawn.z - 24);
        const submitStart = performance.now();
        gpu?.beginFrame(true);
        gpu?.switchTo("frame");
        render();
        gpu?.endFrame();
        if (prior - start >= 250) {
          frameMs.push(time - prior);
          submitMs.push(performance.now() - submitStart);
        } else gpu?.reset();
        prior = time;
      }
      samples.push({
        id,
        frameMs,
        submitMs,
        gpuMs: gpu?.exclusive ? (gpu.snapshot().totalMs ?? null) : null,
      });
    }
    return { samples, preset: chooseMeasuredPreset(samples) };
  } finally {
    gpu?.dispose();
    camera.position.copy(initialPosition);
    camera.quaternion.copy(initialRotation);
    camera.updateMatrixWorld();
  }
}
