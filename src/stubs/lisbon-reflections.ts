import { makeDataTexture } from "../rendering/texture-factory";
import { skyChanged } from "../rendering/sky-irradiance";
import {
  EquirectangularReflectionMapping,
  PMREMGenerator,
  RGBAFormat,
  type ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from "three";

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
    const y = Math.sin(((row + 0.5) / height - 0.5) * Math.PI);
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

type CubeStep = () => void;
type CubeRender = (target: unknown, lod: number, material: ShaderMaterial) => void;

/** Three filters a sky in one call: the source cube and six roughness levels,
 * 42 draws at 256 samples a texel. Record those cubes instead so that a live
 * scene can render one per frame. */
export function recordCubes(generator: PMREMGenerator, bake: () => void): CubeStep[] {
  const host = generator as unknown as { _renderCube: CubeRender };
  const render = host._renderCube;
  const steps: CubeStep[] = [];
  host._renderCube = (target, lod, material) => {
    const uniforms = Object.values(material.uniforms).map((uniform) => [uniform, uniform.value]);
    steps.push(() => {
      for (const [uniform, value] of uniforms) uniform.value = value;
      render.call(generator, target, lod, material);
    });
  };
  try {
    bake();
  } finally {
    host._renderCube = render;
  }
  return steps;
}

/** Amortised PMREM sky reflection. Regenerates only when the quantized sun,
 * cloud and night state changes enough to alter visible ambient colour. */
export class DynamicSkyReflection {
  private readonly generator: PMREMGenerator;
  private target: ReturnType<PMREMGenerator["fromEquirectangular"]> | null = null;
  private key = -1;
  private lastSun: readonly number[] = [];
  private disposed = false;
  private steps: CubeStep[] = [];
  private source?: Texture;

  constructor(renderer: WebGLRenderer) {
    this.generator = new PMREMGenerator(renderer);
  }

  get texture(): Texture | null {
    return this.target?.texture ?? null;
  }

  update(state: DynamicSkyReflectionState): boolean {
    if (this.disposed) return false;
    if (this.steps.length) {
      this.steps.shift()!();
      if (!this.steps.length) this.source?.dispose();
      return false;
    }
    const key =
      Math.round(state.cloudCover * 32) +
      64 * Math.round(state.sunset * 32) +
      4096 * Math.round(state.night * 32);
    if (key === this.key && this.target && !skyChanged(this.lastSun, state.sunDirection))
      return false;
    this.key = key;
    this.lastSun = [...state.sunDirection];
    // Three maps atan(z,x) to longitude. The gradient convention puts +Z
    // at its centre so exchange the horizontal components for the bake.
    const [x, y, z] = state.sunDirection;
    const oriented: DynamicSkyReflectionState = { ...state, sunDirection: [z, y, x] };
    const source = makeDataTexture(
      { name: `sky-gradient`, role: "color", sampling: "linear" },
      dynamicSkyGradientPixels(oriented),
      128,
      64,
      RGBAFormat,
    );
    source.mapping = EquirectangularReflectionMapping;
    const target = this.target;
    if (target) {
      // Neighbouring skies differ by a few percent, so the levels can change
      // in place over the next frames. The texture and its programs stay.
      this.source = source;
      this.steps = recordCubes(this.generator, () =>
        this.generator.fromEquirectangular(source, target),
      );
      return false;
    }
    const next = this.generator.fromEquirectangular(source);
    source.dispose();
    next.texture.name = "lisbon-sky-irradiance";
    this.target = next;
    return true;
  }

  dispose() {
    this.disposed = true;
    this.steps = [];
    this.source?.dispose();
    this.target?.dispose();
    this.target = null;
    this.generator.dispose();
  }
}
