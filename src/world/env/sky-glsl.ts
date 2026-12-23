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
  // Optical path through a curved atmosphere with Rayleigh and forward Mie lobes.
  float cosine=clamp(dot(direction,sunDirection),-1.0,1.0);
  float path=1.0/sqrt(0.012+height*height);
  float rayleigh=0.75*(1.0+cosine*cosine);
  float mie=0.36/pow(max(0.04,1.64-1.60*cosine),1.5);
  vec3 transmission=exp(-vec3(0.085,0.144,0.271)*path);
  vec3 colour=mix(horizon,zenith,pow(height,0.46));
  colour*=0.86+0.14*rayleigh;
  colour+=sunTint*(1.0-transmission)*min(3.0,mie)*0.16*smoothstep(-0.12,0.16,sunDirection.y);
  // Haze thickens towards the horizon; this is the warm band over the Tagus.
  colour = mix(colour, horizon, exp(-height * 9.0) * 0.38);
  float mu = max(dot(direction, sunDirection), 0.0);
  colour += sunTint * (pow(mu, 5.0) * 0.2 + pow(mu, 42.0) * 0.42) * glow;
  return colour;
}
`;

// The dome and the river sample the same moving cloud layers.
export const CLOUD_GLSL = /* glsl */ `
vec2 lisboaCloudField(vec2 projected, sampler2D detail, float time, float cover) {
  vec2 warpSample = texture2D(detail, projected * 0.052 + vec2(0.37, 0.11)).ba;
  vec2 warp = (warpSample - 0.5) * vec2(0.18, 0.12);
  vec2 baseUv = projected * 0.24 + warp + vec2(time * 0.0012, time * 0.00052);
  float broad = texture2D(detail, baseUv).b;
  float middle = texture2D(detail, baseUv * 2.13 - warp * 1.45 + vec2(0.19, 0.53)).b;
  float fine = texture2D(detail, baseUv * 4.07 + warp * 2.1 - vec2(time * 0.0017, time * 0.00061)).a;
  float density = broad * 0.60 + middle * 0.28 + fine * 0.12;
  float threshold = mix(0.58, 0.25, cover);
  return vec2(density, smoothstep(threshold, threshold + 0.22, density) * mix(0.42, 1.0, cover));
}
vec2 lisboaClouds(vec3 direction, sampler2D detail, float time, float cover) {
  vec2 field = lisboaCloudField(direction.xz / max(direction.y + 0.21, 0.18), detail, time, cover);
  return vec2(field.x, field.y * smoothstep(0.012, 0.13, direction.y));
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
