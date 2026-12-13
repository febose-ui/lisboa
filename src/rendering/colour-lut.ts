import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGBAFormat } from "three";
import { applyColourGrade, type ColourGradeSettings } from "../game/colour-grade";

export const DEFAULT_COLOUR_LUT_SIZE = 24;

/**
 * Packed neutral-density 3D LUT. Blue slices are laid out left-to-right so the
 * result can be sampled with a WebGL1-compatible 2D texture in the output pass.
 */
export function createColourLutData(grade: ColourGradeSettings, size = DEFAULT_COLOUR_LUT_SIZE) {
  const dimension = Math.max(2, Math.floor(size));
  const width = dimension * dimension;
  const data = new Uint8Array(dimension * dimension * dimension * 4);
  for (let b = 0; b < dimension; b++) {
    for (let g = 0; g < dimension; g++) {
      for (let r = 0; r < dimension; r++) {
        const input = [r / (dimension - 1), g / (dimension - 1), b / (dimension - 1)] as const;
        const graded = applyColourGrade(input, grade);
        const x = b * dimension + r;
        const cursor = (g * width + x) * 4;
        data[cursor] = Math.round(Math.max(0, Math.min(1, graded[0])) * 255);
        data[cursor + 1] = Math.round(Math.max(0, Math.min(1, graded[1])) * 255);
        data[cursor + 2] = Math.round(Math.max(0, Math.min(1, graded[2])) * 255);
        data[cursor + 3] = 255;
      }
    }
  }
  return { data, size: dimension, width: dimension * dimension, height: dimension };
}

export function createColourLutTexture(grade: ColourGradeSettings, size = DEFAULT_COLOUR_LUT_SIZE) {
  const lut = createColourLutData(grade, size);
  const texture = new DataTexture(lut.data, lut.width, lut.height, RGBAFormat);
  texture.name = "lisboa-procedural-colour-lut";
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, size: lut.size };
}

/** GLSL for sampling the packed LUT. Kept exported so tests can catch drift. */
export const COLOUR_LUT_GLSL = /* glsl */ `
vec3 lisboaSampleColourLut(sampler2D lut, vec3 colour, float size) {
  vec3 clamped = clamp(colour, 0.0, 1.0);
  float blue = clamped.b * (size - 1.0);
  float slice0 = floor(blue);
  float slice1 = min(slice0 + 1.0, size - 1.0);
  float sliceMix = blue - slice0;
  float red = clamped.r * (size - 1.0) + 0.5;
  float green = clamped.g * (size - 1.0) + 0.5;
  vec2 uv0 = vec2((slice0 * size + red) / (size * size), green / size);
  vec2 uv1 = vec2((slice1 * size + red) / (size * size), green / size);
  return mix(texture2D(lut, uv0).rgb, texture2D(lut, uv1).rgb, sliceMix);
}
`;
