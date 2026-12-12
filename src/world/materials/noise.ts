/** Deterministic tileable noise used by original procedural materials. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function latticeNoise(size: number, random: () => number): Float32Array {
  const values = new Float32Array(size * size);
  for (let index = 0; index < values.length; index++) values[index] = random();
  return values;
}

export function sampleTileableLattice(values: Float32Array, size: number, u: number, v: number) {
  const x = u * size;
  const y = v * size;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const corner = (cx: number, cy: number) =>
    values[(((cy % size) + size) % size) * size + (((cx % size) + size) % size)]!;
  const a = corner(x0, y0) * (1 - sx) + corner(x0 + 1, y0) * sx;
  const b = corner(x0, y0 + 1) * (1 - sx) + corner(x0 + 1, y0 + 1) * sx;
  return a * (1 - sy) + b * sy;
}

export interface FbmOptions {
  readonly octaves?: number;
  readonly lacunarity?: number;
  readonly gain?: number;
  readonly baseSize?: number;
}

/** Tileable fractal noise at unit UV scale. All octaves use power-of-two lattice periods. */
export function tileableFbm(x: number, y: number, seed: number, options: FbmOptions = {}): number {
  const octaves = Math.max(1, Math.floor(options.octaves ?? 4));
  const lacunarity = options.lacunarity ?? 2;
  const gain = options.gain ?? 0.5;
  const baseSize = Math.max(1, Math.floor(options.baseSize ?? 8));
  const random = mulberry32(seed);
  let total = 0;
  let amplitude = 1;
  let normalization = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const size = Math.max(1, Math.round(baseSize * lacunarity ** octave));
    const lattice = latticeNoise(size, random);
    total += sampleTileableLattice(lattice, size, x, y) * amplitude;
    normalization += amplitude;
    amplitude *= gain;
  }
  return normalization ? total / normalization : 0;
}

/** Precomputed tileable FBM sampler. Use this inside texture-generation loops;
 * calling tileableFbm per pixel would rebuild every octave lattice per pixel. */
export function createTileableFbmSampler(seed: number, options: FbmOptions = {}) {
  const octaves = Math.max(1, Math.floor(options.octaves ?? 4));
  const lacunarity = options.lacunarity ?? 2;
  const gain = options.gain ?? 0.5;
  const baseSize = Math.max(1, Math.floor(options.baseSize ?? 8));
  const random = mulberry32(seed);
  const layers: {
    readonly size: number;
    readonly lattice: Float32Array;
    readonly amplitude: number;
  }[] = [];
  let amplitude = 1;
  let normalization = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const size = Math.max(1, Math.round(baseSize * lacunarity ** octave));
    layers.push({ size, lattice: latticeNoise(size, random), amplitude });
    normalization += amplitude;
    amplitude *= gain;
  }
  return (x: number, y: number) => {
    let total = 0;
    for (const layer of layers)
      total += sampleTileableLattice(layer.lattice, layer.size, x, y) * layer.amplitude;
    return normalization ? total / normalization : 0;
  };
}

/** Positive-domain hash suitable for deterministic per-building variation. */
export function hash2(x: number, y: number, seed = 0) {
  let h =
    (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
