/** The simulation exposes signed longitudinal speed and no numerical gearbox.
 * Show direction, with a small dead zone for suspension motion at rest. */
export function driveDirection(speedMps: number) {
  return speedMps < -0.15 ? "R" : speedMps > 0.15 ? "D" : "N";
}
export function meterPercent(value: number) {
  return Number.isFinite(value) ? Math.round(100 * Math.max(0, Math.min(1, value))) : 0;
}
