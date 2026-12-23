/**
 * Shared GLSL for the Lisbon sky and the water reflection approximation.
 * Both shaders call `lisboaSkyGradient`, so a reflected ray and the dome behind
 * it agree on colour without a render target.
 */
export const SKY_GRADIENT_GLSL = /* glsl */ `
vec3 lisboaSkyGradient(
  vec3 direction,
  vec3 sunDirection,
  vec3 zenith,
  vec3 horizon,
  vec3 sunTint,
  float glow
) {
  float height = clamp(direction.y, 0.0, 1.0);
  vec3 colour = mix(horizon, zenith, pow(height, 0.62));
  // Haze thickens towards the horizon; this is the warm band over the Tagus.
  colour = mix(colour, horizon, exp(-height * 9.0) * 0.38);
  float mu = max(dot(direction, sunDirection), 0.0);
  colour += sunTint * (pow(mu, 5.0) * 0.2 + pow(mu, 42.0) * 0.42) * glow;
  return colour;
}
`;

/** Software fragment path: the same gradient bands and warm sun without transcendental powers. */
export const SKY_GRADIENT_SOFTWARE_GLSL = /* glsl */ `
vec3 lisboaSkyGradient(
  vec3 direction,
  vec3 sunDirection,
  vec3 zenith,
  vec3 horizon,
  vec3 sunTint,
  float glow
) {
  float height = clamp(direction.y, 0.0, 1.0);
  vec3 colour = mix(horizon, zenith, sqrt(height));
  colour = mix(colour, horizon, (1.0 - min(height * 4.5, 1.0)) * 0.38);
  float mu = max(dot(direction, sunDirection), 0.0);
  colour += sunTint * (smoothstep(0.65, 1.0, mu) * 0.2 + smoothstep(0.96, 1.0, mu) * 0.42) * glow;
  return colour;
}
`;

/** Small deterministic value noise used by clouds and water chop. */
export const NOISE_GLSL = /* glsl */ `
float lisboaHash12(vec2 point) {
  vec3 p3 = fract(vec3(point.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float lisboaHash13(vec3 point) {
  vec3 p3 = fract(point * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float lisboaValueNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 local = fract(point);
  vec2 blend = local * local * (3.0 - 2.0 * local);
  float a = lisboaHash12(cell);
  float b = lisboaHash12(cell + vec2(1.0, 0.0));
  float c = lisboaHash12(cell + vec2(0.0, 1.0));
  float d = lisboaHash12(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
}

float lisboaFbm(vec2 point, int octaves) {
  float value = 0.0;
  float amplitude = 0.5;
  float total = 0.0;
  for (int index = 0; index < 5; index++) {
    if (index >= octaves) break;
    value += lisboaValueNoise(point) * amplitude;
    total += amplitude;
    point = point * 2.03 + vec2(13.7, 7.1);
    amplitude *= 0.5;
  }
  return value / max(total, 0.0001);
}
`;
