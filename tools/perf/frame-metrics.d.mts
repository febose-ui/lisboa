export function percentile(values: readonly number[], fraction: number): number;
export function onePercentLowFps(frameTimesMs: readonly number[]): number;
export function timeToStableMs(
  samples: readonly { atMs: number; frameMs: number }[],
  stableFrameMs?: number,
  consecutive?: number,
): number | null;
export function summarizeFrameSamples(
  samples: readonly { atMs: number; frameMs: number }[],
  stableFrameMs?: number,
): {
  readonly frames: number;
  readonly elapsedMs: number;
  readonly fps: number;
  readonly p50Ms: number;
  readonly over50Ms: number;
  readonly averageMs: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly worstMs: number;
  readonly over25Ms: number;
  readonly over33Ms: number;
  readonly onePercentLowFps: number;
  readonly timeToStableMs: number | null;
};
export function travelFailures(
  name: string,
  reveal: string | undefined,
  timing: ReturnType<typeof summarizeFrameSamples>,
  budget: { stableMs: number; maxOver50: number; maxFrameMs: number },
): string[];
