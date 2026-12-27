export type FootTraceRow = number[];
export function stanceFraction(run: number): number;
export interface StanceSegment {
  start: number;
  frames: number;
  drift: number;
}
export interface StanceOptions {
  trim?: number;
  minFrames?: number;
}
export function stanceDrift(
  trace: readonly FootTraceRow[],
  foot: "left" | "right",
  options?: StanceOptions,
): StanceSegment[];
export function footSlide(
  trace: readonly FootTraceRow[],
  options?: StanceOptions,
): Record<
  "left" | "right",
  { stances: number; driftCmP50: number | null; driftCmMax: number | null }
>;
