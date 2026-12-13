/** Shadow-swimming measurement (R4.5). Pure functions shared by Node tests
 * and the browser page that decodes captures; `edgeMotion` is serialised
 * with toString(), so it must not reference anything outside itself. */

function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++)
      for (let k = 0; k < 4; k++) out[col * 4 + row] += a[k * 4 + row] * b[col * 4 + k];
  return out;
}

function invert(m) {
  const inv = new Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) throw new Error("Singular camera matrix");
  const d = 1 / det;
  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d;
  inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d;
  inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d;
  inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d;
  inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d;
  inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d;
  inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d;
  inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d;
  inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d;
  inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d;
  inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d;
  inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d;
  inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
  return inv;
}

/** Column-major 4×4 that maps frame B's NDC to frame A's clip space for two
 * cameras at the same eye (a pan): P_A · V_A · M_B · P_B⁻¹. With a shared eye
 * the mapping is independent of depth, so every pixel has an exact match. */
export function panTransform(first, second) {
  return multiply(
    multiply(first.projection, invert(first.world)),
    multiply(second.world, invert(second.projection)),
  );
}

/**
 * Resample frame A into frame B's pixels through `transform` and measure how
 * far luminance edges in B moved: normal flow |B − A'| / |∇B| in pixels.
 * Only strong, high-ratio edges are kept (shadow boundaries are 3–6:1, R3; most
 * of the cobble texture falls below `minRatio`). Returns quantiles in pixels.
 * Normal flow is exact inside an edge ramp and over-reads at its ends, where
 * the central difference halves, so the result is an upper bound.
 */
export function edgeMotion(first, second, width, height, transform, roi, options = {}) {
  const minGradient = options.minGradient ?? 15;
  const minRatio = options.minRatio ?? 3;
  const [rx, ry, rw, rh] = roi;
  const at = (image, x, y) => image[y * width + x];
  const bilinear = (image, x, y) => {
    if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return NaN;
    const x0 = Math.min(width - 2, Math.floor(x));
    const y0 = Math.min(height - 2, Math.floor(y));
    const fx = x - x0;
    const fy = y - y0;
    const top = at(image, x0, y0) * (1 - fx) + at(image, x0 + 1, y0) * fx;
    const bottom = at(image, x0, y0 + 1) * (1 - fx) + at(image, x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  const t = transform;
  const flows = [];
  for (let y = Math.max(3, ry); y < Math.min(height - 3, ry + rh); y++) {
    for (let x = Math.max(3, rx); x < Math.min(width - 3, rx + rw); x++) {
      const gx = (at(second, x + 1, y) - at(second, x - 1, y)) / 2;
      const gy = (at(second, x, y + 1) - at(second, x, y - 1)) / 2;
      const g = Math.hypot(gx, gy);
      if (g < minGradient) continue;
      const ux = Math.round((gx / g) * 2);
      const uy = Math.round((gy / g) * 2);
      const bright = at(second, x + ux, y + uy) + 1;
      const dark = at(second, x - ux, y - uy) + 1;
      if (bright / dark < minRatio) continue;
      const nx = ((x + 0.5) / width) * 2 - 1;
      const ny = 1 - ((y + 0.5) / height) * 2;
      const cx = t[0] * nx + t[4] * ny + t[8] * 0.5 + t[12];
      const cy = t[1] * nx + t[5] * ny + t[9] * 0.5 + t[13];
      const cw = t[3] * nx + t[7] * ny + t[11] * 0.5 + t[15];
      const sx = ((cx / cw + 1) / 2) * width - 0.5;
      const sy = ((1 - cy / cw) / 2) * height - 0.5;
      const warped = bilinear(first, sx, sy);
      if (Number.isNaN(warped)) continue;
      flows.push(Math.abs(at(second, x, y) - warped) / g);
    }
  }
  flows.sort((a, b) => a - b);
  const q = (p) =>
    flows.length ? flows[Math.min(flows.length - 1, Math.floor(p * flows.length))] : 0;
  return {
    edges: flows.length,
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: flows.length ? flows[flows.length - 1] : 0,
  };
}

/**
 * Frame difference between two renders of one fixed view, summarised the way
 * a seam shows: as a horizontal band. Returns the worst row mean of |A − B|
 * (in 8-bit luma levels) and the 99th percentile pixel difference. Must stay
 * self-contained: it is serialised with toString().
 */
export function bandDifference(first, second, width, height, roi) {
  const [rx, ry, rw, rh] = roi;
  const all = [];
  let worstRow = 0;
  let worstRowY = -1;
  for (let y = Math.max(0, ry); y < Math.min(height, ry + rh); y++) {
    let sum = 0;
    let count = 0;
    for (let x = Math.max(0, rx); x < Math.min(width, rx + rw); x++) {
      const d = Math.abs(first[y * width + x] - second[y * width + x]);
      sum += d;
      count++;
      all.push(d);
    }
    const mean = count ? sum / count : 0;
    if (mean > worstRow) {
      worstRow = mean;
      worstRowY = y;
    }
  }
  all.sort((a, b) => a - b);
  const p99 = all.length ? all[Math.min(all.length - 1, Math.floor(all.length * 0.99))] : 0;
  const mean = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0;
  return { worstRow, worstRowY, p99, mean };
}
