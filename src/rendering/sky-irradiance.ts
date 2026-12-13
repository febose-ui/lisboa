/** Linear rendering scale. One directional intensity unit represents
 * 30 klx on a surface perpendicular to the beam. */
export const LUX_PER_UNIT = 30_000;

export function skyIrradiance(
  day: number,
  cloud: number,
  sunset: number,
  night: number,
  sun: number,
  limestone: number,
) {
  // Diffuse sky energy replaces part of the attenuated direct beam in cloud.
  const sky = day * (0.82 + 0.24 * cloud) + sunset * 0.16 + night * 0.028;
  // A single bounce, with a hemispherical view factor for vertical walls.
  const reflected = Math.max(0, sun) * limestone * 0.28;
  return {
    sky,
    // Up-facing matte surfaces also need diffuse fill when the source
    // material has no environment sampler (Lambert and Phong).
    diffuse: 0.94 * day + 0.18 * sunset + 0.028 * night,
    bounce: reflected + 0.13 * day + 0.1 * sunset + 0.16 * night,
    floor: 0.065 * night,
  };
}

export function skyChanged(from: readonly number[], to: readonly number[]) {
  const product = Math.hypot(...from) * Math.hypot(...to);
  if (!product) return true;
  return (
    from[0]! * to[0]! + from[1]! * to[1]! + from[2]! * to[2]! < product * Math.cos(Math.PI / 360)
  );
}
