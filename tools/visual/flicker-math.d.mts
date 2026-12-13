export interface FrameSteps {
  maxStep: number;
  p99Step: number;
  meanStep: number;
  worstFrame: number;
}
export function frameSteps(luminance: readonly number[]): FrameSteps;
