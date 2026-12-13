export interface CaptureBudgetResult {
  readonly ok: boolean;
  readonly failures: readonly string[];
}
export function captureMetric(row: unknown, ...names: readonly string[]): number;
export function defaultCaptureSize(budgets: unknown, preset: string): string;
export function evaluateVisualCapture(budgets: unknown, capture: unknown): CaptureBudgetResult;
export function trustedGpu(profile: unknown): unknown;
export function gpuFailures(name: string, preset: unknown, gpu: unknown): string[];
export function textureFailures(
  name: string,
  preset: { maxTextureMiB?: number },
  storage: unknown,
): string[];
export function resourceFailures(
  row: { name: string; rendererPrograms?: unknown; profile?: { textureMB?: number } },
  preset: { maxPrograms?: number; maxTextureMiB?: number },
): string[];
export function hostLoadNote(hostLoad: unknown): string;
