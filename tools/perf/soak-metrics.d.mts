export function slope(values: readonly number[]): number;
export function growth(
  samples: readonly Record<string, number | undefined>[],
  key: string,
): { perSample: number; trend: number; change: number; maxReturnDeviation: number } | null;
export function soakFailures(report: unknown, budgets: unknown): string[];
export function leakFailures(returns: readonly unknown[]): string[];
export function returnDrift(returns: readonly unknown[]): string;
export function matchedReturns(returns: readonly unknown[]): { geometries: number }[];
export function returnFailures(
  arrival: unknown,
  returns: readonly unknown[],
  limits: { heapGrowth: number; resourceDrift: number },
): string[];
