export type CameraTraceRow = [number, number, number, number, number, number, number];
export function percentile(values: readonly number[], p: number): number;
export function variance(values: readonly number[]): number;
export function cameraJerk(
  trace: readonly CameraTraceRow[],
  options?: { maxSpeed?: number },
): number[];
export function pitchResidual(trace: readonly CameraTraceRow[], window?: number): number[];
export function routeMetrics(trace: readonly CameraTraceRow[]): {
  frames: number;
  seconds: number;
  jerkP50: number;
  jerkP99: number;
  clipFrames: number;
  blockedFrames: number;
  pitchVarianceDeg2: number;
  pitchResidualVarianceDeg2: number;
};
export function change(before: number, after: number): number;
