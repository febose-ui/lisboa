/**
 * Temporal shimmer metric for the R12.1 acceptance test.
 *
 * Each frame is a luma image (0–255). For every pixel the accumulator sums the
 * second temporal difference |L(t+1) − 2 L(t) + L(t−1)|. Smooth motion such as
 * a slow pan changes luma nearly linearly over three frames, so its second
 * difference stays small; aliasing makes edge pixels flicker or crawl and the
 * second difference grows. The result is averaged over edge pixels, chosen by
 * the gradient of the mean image, where shimmer is visible.
 *
 * It also reports the per-pixel luma standard deviation over all frames on the
 * same edge pixels, the measure the R12.1 brief names. On a still camera both
 * measure flicker; on a pan the deviation also counts the image moving, so the
 * second difference is the one that isolates shimmer there.
 */
export class TemporalStability {
  private previous: Float32Array | undefined;
  private older: Float32Array | undefined;
  private readonly sum: Float32Array;
  private readonly second: Float32Array;
  private readonly squares: Float32Array;
  private frames = 0;
  private differences = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.sum = new Float32Array(width * height);
    this.second = new Float32Array(width * height);
    this.squares = new Float32Array(width * height);
  }

  push(luma: ArrayLike<number>) {
    const size = this.width * this.height;
    if (luma.length !== size) throw new Error(`Expected ${size} luma samples, got ${luma.length}`);
    const frame = Float32Array.from(luma);
    for (let i = 0; i < size; i++) {
      this.sum[i]! += frame[i]!;
      this.squares[i]! += frame[i]! * frame[i]!;
    }
    if (this.previous && this.older) {
      for (let i = 0; i < size; i++)
        this.second[i]! += Math.abs(frame[i]! - 2 * this.previous[i]! + this.older[i]!);
      this.differences++;
    }
    this.older = this.previous;
    this.previous = frame;
    this.frames++;
  }

  /** `edgeThreshold` is the Sobel magnitude of the mean image, in luma units. */
  result(edgeThreshold = 48) {
    const { width, height } = this;
    if (this.differences === 0) throw new Error("Need at least three frames");
    const mean = (x: number, y: number) => this.sum[y * width + x]! / this.frames;
    let edgeSum = 0,
      edgeDeviation = 0,
      edgeCount = 0,
      allSum = 0,
      allCount = 0;
    for (let y = 1; y < height - 1; y++)
      for (let x = 1; x < width - 1; x++) {
        const gx =
          mean(x + 1, y - 1) +
          2 * mean(x + 1, y) +
          mean(x + 1, y + 1) -
          mean(x - 1, y - 1) -
          2 * mean(x - 1, y) -
          mean(x - 1, y + 1);
        const gy =
          mean(x - 1, y + 1) +
          2 * mean(x, y + 1) +
          mean(x + 1, y + 1) -
          mean(x - 1, y - 1) -
          2 * mean(x, y - 1) -
          mean(x + 1, y - 1);
        const value = this.second[y * width + x]! / this.differences;
        allSum += value;
        allCount++;
        if (Math.hypot(gx, gy) >= edgeThreshold) {
          const i = y * width + x;
          const average = this.sum[i]! / this.frames;
          edgeDeviation += Math.sqrt(
            Math.max(0, this.squares[i]! / this.frames - average * average),
          );
          edgeSum += value;
          edgeCount++;
        }
      }
    return {
      frames: this.frames,
      edgePixels: edgeCount,
      edgeFraction: edgeCount / Math.max(1, allCount),
      /** Mean |second temporal difference| on edge pixels, luma units per frame. */
      edgeShimmer: edgeCount ? edgeSum / edgeCount : 0,
      /** Mean per-pixel luma standard deviation over frames on edge pixels. */
      edgeStdDev: edgeCount ? edgeDeviation / edgeCount : 0,
      allShimmer: allCount ? allSum / allCount : 0,
    };
  }
}

/** Rec. 709 luma of an RGBA8 buffer, optionally downsampled by an integer box. */
export function rgbaToLuma(rgba: ArrayLike<number>, width: number, height: number, box = 1) {
  const step = Math.max(1, Math.floor(box));
  const w = Math.floor(width / step),
    h = Math.floor(height / step);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let total = 0;
      for (let dy = 0; dy < step; dy++)
        for (let dx = 0; dx < step; dx++) {
          const i = ((y * step + dy) * width + (x * step + dx)) * 4;
          total += 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!;
        }
      out[y * w + x] = total / (step * step);
    }
  return { luma: out, width: w, height: h };
}
