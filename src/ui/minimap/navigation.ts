/** Keep junction detail at walking speed, then show more of the road ahead.
 * The radius reaches twice its base value at 90 km/h. */
export function navigationRadius(baseMetres: number, speedMps: number) {
  const t = Math.min(1, Math.max(0, (Math.abs(speedMps) - 2) / 23));
  return baseMetres * (1 + t * t * (3 - 2 * t));
}
