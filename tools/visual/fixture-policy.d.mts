export function fixtureFailures(
  manifest: unknown,
  files: string[],
  views: { name: string }[],
  preset: string,
  viewport: string,
): string[];
export function regressionLimits(thresholds: unknown, name: string): Record<string, number>;
export function fixtureViews<T extends { name: string }>(views: T[], historical: boolean): T[];
