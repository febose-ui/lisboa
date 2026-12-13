export interface CaptureBudgetResult {
  readonly ok: boolean;
  readonly failures: readonly string[];
}
export function captureMetric(row: unknown, ...names: readonly string[]): number;
export function defaultCaptureSize(budgets: unknown, preset: string): string;
export function evaluateVisualCapture(budgets: unknown, capture: unknown): CaptureBudgetResult;
export function gpuFailures(name: string, preset: unknown, gpu: unknown): string[];
