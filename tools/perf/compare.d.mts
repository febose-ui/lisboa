export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface CompareOptions {
  readonly edgeThreshold?: number;
}

export interface CompareResult {
  readonly version: number;
  readonly width: number;
  readonly height: number;
  readonly edgeThreshold: number;
  readonly edgeIou: number;
  readonly edgeCoverageFirst: number;
  readonly edgeCoverageSecond: number;
  readonly lumaCorrelation: number;
  readonly lumaMeanAbsDifference: number;
}

export interface LisboaCompareApi {
  readonly version: number;
  luma(image: RgbaImage): Float32Array;
  sobelEdges(image: RgbaImage, threshold?: number): Uint8Array;
  maskCoverage(mask: Uint8Array): number;
  maskIou(first: Uint8Array, second: Uint8Array): number;
  pearson(first: ArrayLike<number>, second: ArrayLike<number>): number;
  meanAbsoluteDifference(first: ArrayLike<number>, second: ArrayLike<number>): number;
  compare(first: RgbaImage, second: RgbaImage, options?: CompareOptions): CompareResult;
  diffImage(first: RgbaImage, second: RgbaImage): RgbaImage;
}

export const COMPARE_VERSION: number;
export const luma: LisboaCompareApi["luma"];
export const sobelEdges: LisboaCompareApi["sobelEdges"];
export const maskCoverage: LisboaCompareApi["maskCoverage"];
export const maskIou: LisboaCompareApi["maskIou"];
export const pearson: LisboaCompareApi["pearson"];
export const meanAbsoluteDifference: LisboaCompareApi["meanAbsoluteDifference"];
export const compare: LisboaCompareApi["compare"];
export const diffImage: LisboaCompareApi["diffImage"];

declare global {
  interface Window {
    LisboaCompare?: LisboaCompareApi;
  }
}
