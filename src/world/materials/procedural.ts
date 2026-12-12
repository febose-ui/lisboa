import * as THREE from "three";
import { applyTexturePolicy } from "../../rendering/texture-policy";
import { createTileableFbmSampler, hash2 } from "./noise";

export interface GeneratedTextureSet {
  readonly map: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture;
  readonly roughnessMap: THREE.DataTexture;
  readonly height: Float32Array;
  readonly size: number;
}

export interface TextureGeneratorOptions {
  readonly size?: number;
  readonly seed?: number;
  readonly anisotropy?: number;
}

function textureSize(size = 512) {
  return Math.max(64, Math.min(2048, 2 ** Math.round(Math.log2(size))));
}

function color(hex: string): readonly [number, number, number] {
  const value = parseInt(hex.replace("#", ""), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function mix(a: number, b: number, t: number) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function dataTexture(
  data: Uint8Array,
  size: number,
  role: "color" | "data",
  name: string,
  anisotropy: number,
) {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.name = name;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.flipY = false;
  applyTexturePolicy(texture, role === "color" ? "color" : "data", anisotropy, true);
  return texture;
}

/** Sobel height-to-normal conversion with tileable horizontal and vertical edges. */
export function normalFromHeight(height: Float32Array, size: number, strength = 2): Uint8Array {
  const normal = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const index = (y * size + x) * 4;
      normal[index] = Math.round(((-dx * inv + 1) / 2) * 255);
      normal[index + 1] = Math.round(((dy * inv + 1) / 2) * 255);
      normal[index + 2] = Math.round(((inv + 1) / 2) * 255);
      normal[index + 3] = 255;
    }
  }
  return normal;
}

function assemble(
  name: string,
  size: number,
  height: Float32Array,
  colorAt: (index: number, h: number) => readonly [number, number, number],
  roughnessAt: (index: number, h: number) => number,
  anisotropy: number,
  normalStrength = 2,
): GeneratedTextureSet {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  for (let index = 0; index < size * size; index++) {
    const h = height[index]!;
    const [r, g, b] = colorAt(index, h);
    const offset = index * 4;
    albedo[offset] = Math.round(Math.max(0, Math.min(1, r)) * 255);
    albedo[offset + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
    albedo[offset + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
    albedo[offset + 3] = 255;
    const rough = Math.round(Math.max(0.04, Math.min(1, roughnessAt(index, h))) * 255);
    roughness[offset] = rough;
    roughness[offset + 1] = rough;
    roughness[offset + 2] = rough;
    roughness[offset + 3] = 255;
  }
  return {
    map: dataTexture(albedo, size, "color", `${name}-albedo`, anisotropy),
    normalMap: dataTexture(
      normalFromHeight(height, size, normalStrength),
      size,
      "data",
      `${name}-normal`,
      anisotropy,
    ),
    roughnessMap: dataTexture(roughness, size, "data", `${name}-roughness`, anisotropy),
    height,
    size,
  };
}

export interface PlasterOptions extends TextureGeneratorOptions {
  readonly baseColor?: string;
  readonly stainColor?: string;
}

/** Lime-washed Lisbon plaster: grain, repair patches, damp and sill streaks. */
export function createPlasterTexture(options: PlasterOptions = {}): GeneratedTextureSet {
  const size = textureSize(options.size);
  const seed = options.seed ?? 19;
  const anisotropy = options.anisotropy ?? 8;
  const base = color(options.baseColor ?? "#d9c49d");
  const stain = color(options.stainColor ?? "#796f5e");
  const height = new Float32Array(size * size);
  const macro = new Float32Array(size * size);
  const streak = new Float32Array(size * size);
  const broadNoise = createTileableFbmSampler(seed, { octaves: 4, baseSize: 4 });
  const grainNoise = createTileableFbmSampler(seed + 7, { octaves: 5, baseSize: 32 });
  const verticalNoise = createTileableFbmSampler(seed + 13, { octaves: 3, baseSize: 6 });
  const patchNoise = createTileableFbmSampler(seed + 31, { octaves: 2, baseSize: 3 });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const index = y * size + x;
      const broad = broadNoise(u, v);
      const grain = grainNoise(u, v);
      const vertical = verticalNoise(u * 0.35, v * 3.5);
      const patch = patchNoise(u, v);
      macro[index] = broad;
      streak[index] = Math.max(0, vertical - 0.54) * (0.35 + 0.65 * v);
      height[index] = grain * 0.42 + broad * 0.25 + Math.max(0, patch - 0.58) * 0.16;
    }
  }
  return assemble(
    "lime-plaster",
    size,
    height,
    (index) => {
      const grime = Math.min(1, streak[index]! * 1.25 + Math.max(0, macro[index]! - 0.68) * 0.5);
      const lift = (height[index]! - 0.35) * 0.16;
      return [
        mix(base[0]! + lift, stain[0]!, grime * 0.46),
        mix(base[1]! + lift * 0.85, stain[1]!, grime * 0.43),
        mix(base[2]! + lift * 0.68, stain[2]!, grime * 0.38),
      ];
    },
    (index) => 0.72 + height[index]! * 0.18 + streak[index]! * 0.08,
    anisotropy,
    2.4,
  );
}

export interface RoofTileOptions extends TextureGeneratorOptions {
  readonly rows?: number;
  readonly columns?: number;
}

/** Interlocking terracotta barrel tiles with moss, bleaching and mortar shadow. */
export function createRoofTileTexture(options: RoofTileOptions = {}): GeneratedTextureSet {
  const size = textureSize(options.size);
  const seed = options.seed ?? 71;
  const anisotropy = options.anisotropy ?? 8;
  const rows = options.rows ?? 7;
  const columns = options.columns ?? 5;
  const height = new Float32Array(size * size);
  const moss = new Float32Array(size * size);
  const undulationNoise = createTileableFbmSampler(seed + 5, { octaves: 3, baseSize: 12 });
  const mossNoise = createTileableFbmSampler(seed + 17, { octaves: 3, baseSize: 6 });
  const weatherNoise = createTileableFbmSampler(seed + 23, { octaves: 3, baseSize: 5 });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const row = Math.floor(v * rows);
      const column = u * columns + (row % 2) * 0.5;
      const cx = column - Math.floor(column);
      const cy = v * rows - row;
      const barrel = Math.cos((cx - 0.5) * Math.PI * 2) * 0.5 + 0.5;
      const overlap = smoothstep(0.0, 0.14, cy) * (1 - smoothstep(0.9, 1, cy));
      const edge = Math.min(cx, 1 - cx);
      const tileSeed = hash2(Math.floor(column), row, seed);
      const undulation = undulationNoise(u, v) - 0.5;
      const index = y * size + x;
      moss[index] = Math.max(0, mossNoise(u, v) - 0.58) * (0.3 + tileSeed * 0.7);
      height[index] = barrel * 0.48 * overlap + edge * 0.24 + undulation * 0.08 + tileSeed * 0.035;
    }
  }
  return assemble(
    "terracotta-roof",
    size,
    height,
    (index, h) => {
      const weather = weatherNoise((index % size) / size, Math.floor(index / size) / size);
      const bleached = Math.max(0, weather - 0.56) * 0.65;
      const mossy = Math.min(1, moss[index]! * 2.2);
      const base = [
        mix(0.55, 0.78, bleached),
        mix(0.22, 0.57, bleached),
        mix(0.11, 0.39, bleached),
      ] as const;
      return [
        mix(base[0]! * (0.74 + h * 0.42), 0.22, mossy * 0.55),
        mix(base[1]! * (0.76 + h * 0.34), 0.31, mossy * 0.55),
        mix(base[2]! * (0.78 + h * 0.28), 0.18, mossy * 0.55),
      ];
    },
    (index, h) => 0.67 + moss[index]! * 0.22 - h * 0.09,
    anisotropy,
    3.2,
  );
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export interface AzulejoOptions extends TextureGeneratorOptions {
  readonly palette?: readonly [string, string, string];
}

/** Original geometric glazed azulejo panels; not copied from a specific artwork. */
export function createAzulejoTexture(options: AzulejoOptions = {}): GeneratedTextureSet {
  const size = textureSize(options.size);
  const seed = options.seed ?? 133;
  const anisotropy = options.anisotropy ?? 8;
  const palette = (options.palette ?? ["#e9e2cf", "#1f5f99", "#d5a62a"]).map(color);
  const height = new Float32Array(size * size);
  const pattern = new Float32Array(size * size);
  const glazeNoiseSampler = createTileableFbmSampler(seed + 3, { octaves: 4, baseSize: 24 });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const cells = 4;
      const cu = (u * cells) % 1;
      const cv = (v * cells) % 1;
      const cellX = Math.floor(u * cells);
      const cellY = Math.floor(v * cells);
      const rotation = Math.floor(hash2(cellX, cellY, seed) * 4);
      let a = cu - 0.5;
      let b = cv - 0.5;
      for (let i = 0; i < rotation; i++) [a, b] = [b, -a];
      const petal = Math.max(0, 0.42 - Math.hypot(a, b + 0.18)) * 2.1;
      const diamond = Math.max(0, 0.34 - (Math.abs(a) + Math.abs(b)) * 0.55);
      const grout = Math.min(cu, 1 - cu, cv, 1 - cv) < 0.018 ? 1 : 0;
      const glazeNoise = glazeNoiseSampler(u, v);
      const index = y * size + x;
      pattern[index] = grout ? -1 : petal > diamond ? 1 : diamond > 0.18 ? 2 : 0;
      height[index] = grout ? 0.08 : 0.38 + petal * 0.18 + glazeNoise * 0.1;
    }
  }
  return assemble(
    "azulejo-panel",
    size,
    height,
    (index) => {
      const p = pattern[index]!;
      const source =
        p < 0 ? color("#6c675c") : p === 1 ? palette[1]! : p === 2 ? palette[2]! : palette[0]!;
      const glaze = 0.9 + height[index]! * 0.18;
      return [source[0]! * glaze, source[1]! * glaze, source[2]! * glaze];
    },
    (index) => (pattern[index]! < 0 ? 0.78 : 0.24 + (1 - height[index]!) * 0.12),
    anisotropy,
    2.7,
  );
}

/** Worn granite kerb and stair stone with chipped edges and dark joints. */
export function createGraniteTexture(options: TextureGeneratorOptions = {}): GeneratedTextureSet {
  const size = textureSize(options.size);
  const seed = options.seed ?? 211;
  const anisotropy = options.anisotropy ?? 8;
  const height = new Float32Array(size * size);
  const grainNoise = createTileableFbmSampler(seed, { octaves: 5, baseSize: 36 });
  const chipNoise = createTileableFbmSampler(seed + 9, { octaves: 3, baseSize: 14 });
  const speckleNoise = createTileableFbmSampler(seed + 21, { octaves: 3, baseSize: 72 });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const rows = 3;
      const row = Math.floor(v * rows);
      const columns = 4;
      const column = u * columns + (row % 2) * 0.5;
      const cx = column - Math.floor(column);
      const cy = v * rows - row;
      const edge = Math.min(cx, 1 - cx, cy, 1 - cy);
      const grain = grainNoise(u, v);
      const chip = Math.max(0, chipNoise(u, v) - 0.66);
      height[y * size + x] =
        0.34 + grain * 0.3 + smoothstep(0.015, 0.12, edge) * 0.22 - chip * 0.24;
    }
  }
  return assemble(
    "worn-granite",
    size,
    height,
    (index, h) => {
      const speckle = speckleNoise((index % size) / size, Math.floor(index / size) / size);
      const tone = 0.34 + h * 0.28 + (speckle > 0.68 ? 0.13 : 0);
      return [tone * 1.02, tone, tone * 0.94];
    },
    (_index, h) => 0.72 - h * 0.14,
    anisotropy,
    2.2,
  );
}
