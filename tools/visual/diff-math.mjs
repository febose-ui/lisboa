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

/** Union mask of high-frequency luma edges in either image. */
export function edgeMask(first, second, threshold = 18) {
  if (first.width !== second.width || first.height !== second.height)
    throw new Error("Images must match in size");
  const firstLuma = lumaSamples(first);
  const secondLuma = lumaSamples(second);
  const { width, height } = first;
  const mask = new Uint8Array(width * height);
  const mark = (samples) => {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const index = y * width + x;
        const gx =
          samples[index + 1] -
          samples[index - 1] +
          0.5 * (samples[index + width + 1] - samples[index + width - 1]) +
          0.5 * (samples[index - width + 1] - samples[index - width - 1]);
        const gy =
          samples[index + width] -
          samples[index - width] +
          0.5 * (samples[index + width + 1] - samples[index - width + 1]) +
          0.5 * (samples[index + width - 1] - samples[index - width - 1]);
        if (Math.hypot(gx, gy) >= threshold) mask[index] = 1;
      }
    }
  };
  mark(firstLuma);
  mark(secondLuma);
  return mask;
}

/** Fraction of high-frequency edge pixels whose colour changed beyond tolerance. */
export function edgeChangedPixelRatio(first, second, tolerance = 8, edgeThreshold = 18) {
  if (first.data.length !== second.data.length) throw new Error("Images must have the same size");
  const mask = edgeMask(first, second, edgeThreshold);
  let edges = 0;
  let changed = 0;
  for (let index = 0; index < mask.length; index++) {
    if (!mask[index]) continue;
    edges++;
    const pixel = index * 4;
    const delta = Math.max(
      Math.abs(first.data[pixel] - second.data[pixel]),
      Math.abs(first.data[pixel + 1] - second.data[pixel + 1]),
      Math.abs(first.data[pixel + 2] - second.data[pixel + 2]),
    );
    if (delta > tolerance) changed++;
  }
  return { ratio: edges ? changed / edges : 0, edgePixels: edges, changedEdgePixels: changed };
}

export function compareVisual(first, second, options = {}) {
  if (first.width !== second.width || first.height !== second.height)
    throw new Error(
      `Images must match in size: ${first.width}x${first.height} vs ${second.width}x${second.height}`,
    );
  const firstLuma = lumaSamples(first);
  const secondLuma = lumaSamples(second);
  const tolerance = options.changedTolerance ?? 8;
  const edgeChange = edgeChangedPixelRatio(first, second, tolerance, options.edgeThreshold ?? 18);
  return {
    width: first.width,
    height: first.height,
    lumaCorrelation: pearsonCorrelation(firstLuma, secondLuma),
    lumaMeanAbsDifference: meanAbsoluteDifference(firstLuma, secondLuma),
    rgbMeanAbsDifference: rgbMeanAbsoluteDifference(first, second),
    changedPixelRatio: changedPixelRatio(first, second, tolerance),
    edgeChangedPixelRatio: edgeChange.ratio,
    edgePixels: edgeChange.edgePixels,
    changedEdgePixels: edgeChange.changedEdgePixels,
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

/** Rec.709 linear luminance for EV ratios. Clipping is a display-code test. */
export function regionLight(image, box) {
  const [x, y, w, h] = box;
  if (
    !box.every(Number.isInteger) ||
    x < 0 ||
    y < 0 ||
    w < 1 ||
    h < 1 ||
    x + w > image.width ||
    y + h > image.height
  )
    throw new RangeError("Invalid sample region");
  function decode(value) {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  let light = 0,
    clipped = 0;
  for (let row = y; row < y + h; row++)
    for (let col = x; col < x + w; col++) {
      const i = 4 * (row * image.width + col);
      const r = image.data[i],
        g = image.data[i + 1],
        b = image.data[i + 2];
      light += 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b);
      if (0.2126 * r + 0.7152 * g + 0.0722 * b >= 250) clipped++;
    }
  return { mean: light / (w * h), clipped: clipped / (w * h) };
}
