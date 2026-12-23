export interface RgbaImageLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
export function lumaSamples(image: RgbaImageLike): Float32Array;
export function pearsonCorrelation(first: ArrayLike<number>, second: ArrayLike<number>): number;
export function meanAbsoluteDifference(first: ArrayLike<number>, second: ArrayLike<number>): number;
export function rgbMeanAbsoluteDifference(first: RgbaImageLike, second: RgbaImageLike): number;
export function changedPixelRatio(
  first: RgbaImageLike,
  second: RgbaImageLike,
  tolerance?: number,
): number;
export function edgeMask(
  first: RgbaImageLike,
  second: RgbaImageLike,
  threshold?: number,
): Uint8Array;
export function edgeChangedPixelRatio(
  first: RgbaImageLike,
  second: RgbaImageLike,
  tolerance?: number,
  edgeThreshold?: number,
): { ratio: number; edgePixels: number; changedEdgePixels: number };
export function compareVisual(
  first: RgbaImageLike,
  second: RgbaImageLike,
  options?: { changedTolerance?: number; edgeThreshold?: number },
): {
  width: number;
  height: number;
  lumaCorrelation: number;
  lumaMeanAbsDifference: number;
  rgbMeanAbsDifference: number;
  changedPixelRatio: number;
  edgeChangedPixelRatio: number;
  edgePixels: number;
  changedEdgePixels: number;
  changedTolerance: number;
};
export function writeDiffImage(
  first: RgbaImageLike,
  second: RgbaImageLike,
  target: RgbaImageLike,
  amplification?: number,
): RgbaImageLike;
export function regionLight(
  image: RgbaImageLike,
  box: readonly number[],
): { mean: number; clipped: number };
