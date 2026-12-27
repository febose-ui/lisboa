export interface CameraMatrices {
  readonly projection: readonly number[];
  readonly world: readonly number[];
}
export interface EdgeMotion {
  readonly edges: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
}
export function panTransform(first: CameraMatrices, second: CameraMatrices): number[];
export function edgeMotion(
  first: ArrayLike<number>,
  second: ArrayLike<number>,
  width: number,
  height: number,
  transform: readonly number[],
  roi: readonly [number, number, number, number],
  options?: { minGradient?: number; minRatio?: number },
): EdgeMotion;
export function bandDifference(
  first: ArrayLike<number>,
  second: ArrayLike<number>,
  width: number,
  height: number,
  roi: readonly [number, number, number, number],
): { worstRow: number; worstRowY: number; p99: number; mean: number };
