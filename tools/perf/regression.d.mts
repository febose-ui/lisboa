export interface PerfMetrics {
  readonly routeAverageFps: number | null;
  readonly baselineFps: number | null;
  readonly routeMinFps: number | null;
  readonly drawCallsPerFrame: number | null;
  readonly trianglesPerFrame: number | null;
  readonly jsHeapMB: number | null;
  readonly longTasksCount: number | null;
  readonly longTasksMs: number | null;
  readonly coldStartMs: number | null;
  readonly transferBytes: number | null;
  readonly mapUnpackMs: number | null;
}

export interface PerfLimits {
  readonly minFpsRatio: number;
  readonly minRouteAverageFps: number;
  readonly maxDrawCallsRatio: number;
  readonly maxDrawCallsSlack: number;
  readonly maxTrianglesRatio: number;
  readonly maxTrianglesSlack: number;
  readonly maxHeapRatio: number;
  readonly maxHeapSlackMB: number;
  readonly maxLongTasksRatio: number;
  readonly maxLongTasksSlack: number;
  readonly maxLongTasksMsRatio: number;
  readonly maxLongTasksMsSlack: number;
  readonly maxColdStartRatio: number;
  readonly maxColdStartSlackMs: number;
  readonly maxTransferRatio: number;
  readonly maxTransferSlackBytes: number;
  readonly maxTransferBytes: number;
  readonly maxMapUnpackRatio: number;
  readonly maxMapUnpackSlackMs: number;
}

export interface PerfBaselineProfile {
  readonly commit?: string | null;
  readonly generatedAt?: string | null;
  readonly host?: Record<string, unknown>;
  readonly metrics: Partial<PerfMetrics>;
  readonly limits?: Partial<PerfLimits>;
}

export interface PerfCheck {
  readonly id: string;
  readonly label: string;
  readonly measured: number | null;
  readonly baseline: number | null;
  readonly limit: number | null;
  readonly unit: string;
  readonly direction: "min" | "max";
  readonly pass: boolean;
  readonly skipped: boolean;
  readonly note?: string;
}

export interface PerfRegressionResult {
  readonly profile: string | null;
  readonly commit: string | null;
  readonly baselineCommit: string | null;
  readonly status: "pass" | "fail";
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly metrics: PerfMetrics;
  readonly checks: readonly PerfCheck[];
}

export const PROFILE_BY_WORLD: Record<string, string>;
export const DEFAULT_LIMITS: PerfLimits;
export function profileForReport(report: unknown): string | null;
export function extractMetrics(report: unknown): PerfMetrics;
export function evaluateRegression(
  report: unknown,
  baseline: PerfBaselineProfile | undefined,
  options?: { profile?: string | null; limits?: Partial<PerfLimits> },
): PerfRegressionResult;
export function formatRegressionMarkdown(result: PerfRegressionResult): string;
