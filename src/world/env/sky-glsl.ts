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

// The dome and the river sample the same moving cloud layers.
export const CLOUD_GLSL = /* glsl */ `
vec2 lisboaClouds(vec3 direction, sampler2D detail, float time, float cover) {
  vec2 projected = direction.xz / max(direction.y + 0.21, 0.18);
  float broad = texture2D(detail, projected * 0.28 + vec2(time * 0.0016, time * 0.0007)).b;
  float fine = texture2D(detail, projected * 0.58 - vec2(time * 0.0024, time * 0.0009)).a;
  float density = broad * 0.78 + fine * 0.22;
  float threshold = mix(0.65, 0.25, cover);
  float opacity = smoothstep(threshold, threshold + 0.17, density);
  opacity *= smoothstep(0.012, 0.13, direction.y) * mix(0.26, 1.0, cover);
  return vec2(density, opacity);
}
`;

/** Deterministic positions and brightness for the star field. */
export const NOISE_GLSL = /* glsl */ `
float lisboaHash12(vec2 point) {
  vec3 p3 = fract(vec3(point.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

`;
