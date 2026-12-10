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

/** Prefiltered environment for the vehicle and landmark metals. */
export function createSkyReflection(renderer: WebGLRenderer): Texture {
  const width = 128;
  const height = 64;
  const source = new DataTexture(skyGradientPixels(width, height), width, height, RGBAFormat);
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
