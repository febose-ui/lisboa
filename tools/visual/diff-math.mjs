/** Visual-regression diff primitives shared by Node tests and the browser decoder. */

export function lumaSamples(image) {
  const { width, height, data } = image;
  const out = new Float32Array(width * height);
  for (let index = 0, pixel = 0; index < out.length; index++, pixel += 4) {
    out[index] = 0.2126 * data[pixel] + 0.7152 * data[pixel + 1] + 0.0722 * data[pixel + 2];
  }
  return out;
}

export function pearsonCorrelation(first, second) {
  if (first.length !== second.length) throw new Error("Samples must have the same length");
  if (!first.length) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let index = 0; index < first.length; index++) {
    sumA += first[index];
    sumB += second[index];
  }
  const meanA = sumA / first.length;
  const meanB = sumB / second.length;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (let index = 0; index < first.length; index++) {
    const a = first[index] - meanA;
    const b = second[index] - meanB;
    covariance += a * b;
    varianceA += a * a;
    varianceB += b * b;
  }
  if (varianceA === 0 || varianceB === 0) return meanA === meanB ? 1 : 0;
  return covariance / Math.sqrt(varianceA * varianceB);
}

export function meanAbsoluteDifference(first, second) {
  if (first.length !== second.length) throw new Error("Samples must have the same length");
  if (!first.length) return 0;
  let total = 0;
  for (let index = 0; index < first.length; index++)
    total += Math.abs(first[index] - second[index]);
  return total / first.length;
}

export function rgbMeanAbsoluteDifference(first, second) {
  if (first.data.length !== second.data.length) throw new Error("Images must have the same size");
  let total = 0;
  let channels = 0;
  for (let pixel = 0; pixel < first.data.length; pixel += 4) {
    total +=
      Math.abs(first.data[pixel] - second.data[pixel]) +
      Math.abs(first.data[pixel + 1] - second.data[pixel + 1]) +
      Math.abs(first.data[pixel + 2] - second.data[pixel + 2]);
    channels += 3;
  }
  return channels ? total / channels : 0;
}

/** Fraction of pixels whose worst RGB channel differs by more than tolerance. */
export function changedPixelRatio(first, second, tolerance = 8) {
  if (first.data.length !== second.data.length) throw new Error("Images must have the same size");
  let changed = 0;
  const pixels = first.data.length / 4;
  for (let pixel = 0; pixel < first.data.length; pixel += 4) {
    const delta = Math.max(
      Math.abs(first.data[pixel] - second.data[pixel]),
      Math.abs(first.data[pixel + 1] - second.data[pixel + 1]),
      Math.abs(first.data[pixel + 2] - second.data[pixel + 2]),
    );
    if (delta > tolerance) changed++;
  }
  return pixels ? changed / pixels : 0;
}

export function compareVisual(first, second, options = {}) {
  if (first.width !== second.width || first.height !== second.height)
    throw new Error(
      `Images must match in size: ${first.width}x${first.height} vs ${second.width}x${second.height}`,
    );
  const firstLuma = lumaSamples(first);
  const secondLuma = lumaSamples(second);
  const tolerance = options.changedTolerance ?? 8;
  return {
    width: first.width,
    height: first.height,
    lumaCorrelation: pearsonCorrelation(firstLuma, secondLuma),
    lumaMeanAbsDifference: meanAbsoluteDifference(firstLuma, secondLuma),
    rgbMeanAbsDifference: rgbMeanAbsoluteDifference(first, second),
    changedPixelRatio: changedPixelRatio(first, second, tolerance),
    changedTolerance: tolerance,
  };
}

/** Amplified RGB absolute-difference image data for a browser canvas. */
export function writeDiffImage(first, second, target, amplification = 4) {
  if (first.data.length !== second.data.length || target.data.length !== first.data.length)
    throw new Error("Diff images must have the same size");
  for (let pixel = 0; pixel < target.data.length; pixel += 4) {
    target.data[pixel] = Math.min(
      255,
      Math.abs(first.data[pixel] - second.data[pixel]) * amplification,
    );
    target.data[pixel + 1] = Math.min(
      255,
      Math.abs(first.data[pixel + 1] - second.data[pixel + 1]) * amplification,
    );
    target.data[pixel + 2] = Math.min(
      255,
      Math.abs(first.data[pixel + 2] - second.data[pixel + 2]) * amplification,
    );
    target.data[pixel + 3] = 255;
  }
  return target;
}
