/** Normal-incidence air/water reflectance. Angles use the surface normal. */
export const WATER_F0 = ((1.333 - 1) / (1.333 + 1)) ** 2;
export function waterFresnel(cosine: number) {
  return WATER_F0 + (1 - WATER_F0) * (1 - Math.max(0, Math.min(1, cosine))) ** 5;
}

// Direction in a frame aligned with local wind, wavelength and amplitude (m).
const waves = [
  [1, 0, 4.7, 0.036],
  [0.8, 0.6, 2.1, 0.017],
  [0.6, -0.8, 0.87, 0.006],
] as const;
const spectrum = waves.map(([x, z, length, height]) => {
  const k = (2 * Math.PI) / length;
  return { x, z, k, height, rate: Math.sqrt(9.81 * k) };
});
export function estuarySlope(x: number, z: number, seconds: number) {
  let dx = 0,
    dz = 0;
  for (const wave of spectrum) {
    const slope =
      wave.k * wave.height * Math.cos((wave.x * x + wave.z * z) * wave.k - seconds * wave.rate);
    dx += slope * wave.x;
    dz += slope * wave.z;
  }
  return [dx, dz];
}

export const ESTUARY_GLSL = `
vec2 estuarySlope(vec2 p,float t,float distanceM){
  vec2 slope=vec2(0.0);
  ${spectrum
    .map(({ x, z, k, height, rate }) => {
      const axis = "vec2(" + x.toFixed(2) + "," + z.toFixed(2) + ")";
      return `slope+=${axis}*${(k * height).toFixed(8)}*cos(dot(p,${axis})*${k.toFixed(8)}-t*${rate.toFixed(8)})*(1.0-smoothstep(${(500 / k).toFixed(2)},${(1200 / k).toFixed(2)},distanceM));`;
    })
    .join("\n")}
  return slope;
}`;
