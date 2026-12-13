import {
  DataTexture,
  EquirectangularReflectionMapping,
  LinearFilter,
  PMREMGenerator,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  type WebGLRenderer,
} from "three";

/** Original sky gradient for paint and glass reflections: zenith, horizon, ground. */
export function skyGradientPixels(width = 128, height = 64): Uint8Array {
  const zenith = [86, 135, 196];
  const horizon = [226, 233, 236];
  const ground = [104, 98, 88];
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    // Row 0 is the bottom of the equirectangular image (looking down).
    const v = row / (height - 1);
    const colour =
      v < 0.5
        ? mix(ground, horizon, Math.pow(v / 0.5, 6))
        : mix(horizon, zenith, Math.pow((v - 0.5) / 0.5, 0.55));
    for (let column = 0; column < width; column++) {
      // A soft bright band toward the sun side keeps highlights directional.
      const sun = Math.max(0, Math.cos(((column / width) * 2 - 0.25) * Math.PI)) ** 8;
      const lift = v >= 0.5 ? sun * 40 * (1 - (v - 0.5) * 1.6) : 0;
      const index = (row * width + column) * 4;
      data[index] = Math.min(255, colour[0]! + lift);
      data[index + 1] = Math.min(255, colour[1]! + lift * 0.95);
      data[index + 2] = Math.min(255, colour[2]! + lift * 0.8);
      data[index + 3] = 255;
    }
  }
  return data;
}

function mix(a: number[], b: number[], t: number) {
  return a.map((value, index) => value + (b[index]! - value) * t);
}

export interface DynamicSkyReflectionState {
  readonly zenith: { readonly r: number; readonly g: number; readonly b: number };
  readonly horizon: { readonly r: number; readonly g: number; readonly b: number };
  readonly ground: { readonly r: number; readonly g: number; readonly b: number };
  readonly sunTint: { readonly r: number; readonly g: number; readonly b: number };
  readonly sunDirection: readonly [number, number, number];
  readonly daylight: number;
  readonly sunset: number;
  readonly cloudCover: number;
  readonly night: number;
}

function linearByte(channel: number) {
  return Math.round(Math.max(0, Math.min(1, channel)) ** (1 / 2.2) * 255);
}

function directionPixel(
  state: DynamicSkyReflectionState,
  x: number,
  y: number,
  z: number,
  sunDot: number,
): [number, number, number] {
  const elevation = Math.max(0, Math.min(1, (y + 1) / 2));
  const horizonBlend = Math.min(1, Math.max(0, elevation / 0.5));
  const zenithBlend = Math.min(1, Math.max(0, (elevation - 0.5) / 0.5));
  let rgb: [number, number, number] = [0, 0, 0];
  for (let channel = 0; channel < 3; channel++) {
    const key = (channel === 0 ? "r" : channel === 1 ? "g" : "b") as "r" | "g" | "b";
    const low = state.ground[key] + (state.horizon[key] - state.ground[key]) * horizonBlend ** 5;
    const high =
      state.horizon[key] + (state.zenith[key] - state.horizon[key]) * zenithBlend ** 0.55;
    rgb[channel] = elevation < 0.5 ? low : high;
  }
  const cloudDim = 1 - state.cloudCover * 0.62;
  const sunGlow = Math.max(0, sunDot) ** 18 * state.daylight * cloudDim;
  const sunsetGlow = Math.max(0, sunDot) ** 4 * state.sunset * (1 - Math.abs(y)) ** 2;
  const lift = sunGlow * 0.42 + sunsetGlow * 0.34;
  rgb = rgb.map((value, channel) => {
    const key = (channel === 0 ? "r" : channel === 1 ? "g" : "b") as "r" | "g" | "b";
    return value + state.sunTint[key] * lift;
  }) as [number, number, number];
  // A very faint urban skyglow remains at night; it is deliberately far below
  // daylight so shaded streets stay blue instead of glowing.
  const urban = state.night * (1 - Math.abs(y)) ** 3 * 0.018;
  rgb[0] += urban * 1.25;
  rgb[1] += urban * 0.9;
  rgb[2] += urban * 0.55;
  return rgb;
}

/** Time-aware equirectangular sky used for city image-based lighting. */
export function dynamicSkyGradientPixels(
  state: DynamicSkyReflectionState,
  width = 128,
  height = 64,
): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  const length = Math.hypot(...state.sunDirection) || 1;
  const sun = state.sunDirection.map((value) => value / length);
  for (let row = 0; row < height; row++) {
    const y = (row / (height - 1)) * 2 - 1;
    const horizontal = Math.sqrt(Math.max(0, 1 - y * y));
    for (let column = 0; column < width; column++) {
      const theta = (column / width) * Math.PI * 2 - Math.PI;
      const x = Math.sin(theta) * horizontal;
      const z = Math.cos(theta) * horizontal;
      const sunDot = x * sun[0]! + y * sun[1]! + z * sun[2]!;
      const rgb = directionPixel(state, x, y, z, sunDot);
      const index = (row * width + column) * 4;
      data[index] = linearByte(rgb[0]);
      data[index + 1] = linearByte(rgb[1]);
      data[index + 2] = linearByte(rgb[2]);
      data[index + 3] = 255;
    }
  }
  return data;
}

/** Amortised PMREM sky reflection. Regenerates only when the quantized sun,
 * cloud and night state changes enough to alter visible ambient colour. */
export class DynamicSkyReflection {
  private readonly generator: PMREMGenerator;
  private target: import("three").WebGLRenderTarget | null = null;
  private key = "";
  private disposed = false;

  constructor(renderer: WebGLRenderer) {
    this.generator = new PMREMGenerator(renderer);
  }

  get texture(): Texture | null {
    return this.target?.texture ?? null;
  }

  update(state: DynamicSkyReflectionState): boolean {
    if (this.disposed) return false;
    const key = [
      Math.round(state.sunDirection[0] * 24),
      Math.round(state.sunDirection[1] * 24),
      Math.round(state.sunDirection[2] * 24),
      Math.round(state.cloudCover * 8),
      Math.round(state.sunset * 8),
      Math.round(state.night * 8),
    ].join(":");
    if (key === this.key && this.target) return false;
    this.key = key;
    const source = new DataTexture(dynamicSkyGradientPixels(state), 128, 64, RGBAFormat);
    source.name = `sky-gradient`;
    source.mapping = EquirectangularReflectionMapping;
    source.colorSpace = SRGBColorSpace;
    source.magFilter = LinearFilter;
    source.minFilter = LinearFilter;
    source.needsUpdate = true;
    const next = this.generator.fromEquirectangular(source);
    source.dispose();
    this.target?.dispose();
    this.target = next;
    return true;
  }

  dispose() {
    this.disposed = true;
    this.target?.dispose();
    this.target = null;
    this.generator.dispose();
  }
}

/** Prefiltered environment for the vehicle and landmark metals. */
export function createSkyReflection(renderer: WebGLRenderer): Texture {
  const width = 128;
  const height = 64;
  const source = new DataTexture(skyGradientPixels(width, height), width, height, RGBAFormat);
  source.name = `sky-gradient`;
  source.mapping = EquirectangularReflectionMapping;
  source.colorSpace = SRGBColorSpace;
  source.magFilter = LinearFilter;
  source.minFilter = LinearFilter;
  source.needsUpdate = true;
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromEquirectangular(source);
  source.dispose();
  generator.dispose();
  return target.texture;
}
