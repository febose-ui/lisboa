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
export function compareVisual(
  first: RgbaImageLike,
  second: RgbaImageLike,
  options?: { changedTolerance?: number },
): {
  width: number;
  height: number;
  lumaCorrelation: number;
  lumaMeanAbsDifference: number;
  rgbMeanAbsDifference: number;
  changedPixelRatio: number;
  changedTolerance: number;
};
export function writeDiffImage(
  first: RgbaImageLike,
  second: RgbaImageLike,
  target: RgbaImageLike,
  amplification?: number,
): RgbaImageLike;
