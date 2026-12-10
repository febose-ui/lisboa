/**
 * Image comparison primitives shared by the top-down OSM harness and its unit
 * tests. Plain ESM so the browser can load the same file as a module script
 * (the CLI harness injects it into the page) and also sets a global for the
 * harness to call.
 *
 * Inputs are ImageData-shaped: { width, height, data: Uint8ClampedArray }.
 */

export const COMPARE_VERSION = 1;

/** Rec. 709 luma, 0..255. */
export function luma(image) {
  const { width, height, data } = image;
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
  }
  return out;
}

/**
 * Sobel gradient magnitude from luma. Returns a 0/255 mask. Border pixels are
 * always 0 so both images are treated the same way.
 */
export function sobelEdges(image, threshold = 48) {
  const { width, height } = image;
  const gray = luma(image);
  const mask = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const tl = gray[i - width - 1];
      const tc = gray[i - width];
      const tr = gray[i - width + 1];
      const ml = gray[i - 1];
      const mr = gray[i + 1];
      const bl = gray[i + width - 1];
      const bc = gray[i + width];
      const br = gray[i + width + 1];
      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      mask[i] = Math.hypot(gx, gy) >= threshold ? 255 : 0;
    }
  }
  return mask;
}

export function maskCoverage(mask) {
  if (mask.length === 0) return 0;
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) count++;
  return count / mask.length;
}

/** Intersection over union of two binary masks. Empty/empty counts as 1. */
export function maskIou(first, second) {
  if (first.length !== second.length) throw new Error("Masks must have the same length");
  let intersection = 0;
  let union = 0;
  for (let i = 0; i < first.length; i++) {
    const a = first[i] ? 1 : 0;
    const b = second[i] ? 1 : 0;
    if (a && b) intersection++;
    if (a || b) union++;
  }
  return union === 0 ? 1 : intersection / union;
}

/** Pearson correlation. Returns 0 when either input has zero variance. */
export function pearson(first, second) {
  if (first.length !== second.length) throw new Error("Samples must have the same length");
  const count = first.length;
  if (count === 0) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < count; i++) {
    sumA += first[i];
    sumB += second[i];
  }
  const meanA = sumA / count;
  const meanB = sumB / count;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (let i = 0; i < count; i++) {
    const da = first[i] - meanA;
    const db = second[i] - meanB;
    covariance += da * db;
    varianceA += da * da;
    varianceB += db * db;
  }
  if (varianceA === 0 || varianceB === 0) return 0;
  return covariance / Math.sqrt(varianceA * varianceB);
}

/** Mean absolute difference over luma, 0..255. */
export function meanAbsoluteDifference(first, second) {
  if (first.length !== second.length) throw new Error("Samples must have the same length");
  if (first.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < first.length; i++) total += Math.abs(first[i] - second[i]);
  return total / first.length;
}

/**
 * Compare two equally sized images. `edgeIou` is the fraction of Sobel-edge
 * pixels shared by both; `lumaCorrelation` is Pearson over luma.
 *
 * These are exploratory map-agreement indicators, not a geo-referencing
 * guarantee. See tools/perf/README.md.
 */
export function compare(first, second, options = {}) {
  if (first.width !== second.width || first.height !== second.height) {
    throw new Error(
      `Images must match in size: ${first.width}x${first.height} vs ${second.width}x${second.height}`,
    );
  }
  const threshold = options.edgeThreshold ?? 48;
  const lumaFirst = luma(first);
  const lumaSecond = luma(second);
  const edgesFirst = sobelEdges(first, threshold);
  const edgesSecond = sobelEdges(second, threshold);
  return {
    version: COMPARE_VERSION,
    width: first.width,
    height: first.height,
    edgeThreshold: threshold,
    edgeIou: maskIou(edgesFirst, edgesSecond),
    edgeCoverageFirst: maskCoverage(edgesFirst),
    edgeCoverageSecond: maskCoverage(edgesSecond),
    lumaCorrelation: pearson(lumaFirst, lumaSecond),
    lumaMeanAbsDifference: meanAbsoluteDifference(lumaFirst, lumaSecond),
  };
}

export function diffImage(first, second) {
  if (first.width !== second.width || first.height !== second.height) {
    throw new Error("Images must match in size");
  }
  const out = new Uint8ClampedArray(first.data.length);
  for (let p = 0; p < out.length; p += 4) {
    const value = Math.abs(first.data[p] - second.data[p]);
    out[p] = value;
    out[p + 1] = value;
    out[p + 2] = value;
    out[p + 3] = 255;
  }
  return { width: first.width, height: first.height, data: out };
}

if (typeof window !== "undefined") {
  window.LisboaCompare = {
    version: COMPARE_VERSION,
    luma,
    sobelEdges,
    maskCoverage,
    maskIou,
    pearson,
    meanAbsoluteDifference,
    compare,
    diffImage,
  };
}
