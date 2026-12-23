/** Police beacon timing under the R16.2 photosensitivity rules (see
 * game/photosensitivity.ts): at most three flashes per second for the bar. */
/** Police light bar timing: the two lamps share one 0.8 s cycle, so the
 * bar as a whole flashes 2.5 times per second. */
export const BEACON = {
  period: 0.8,
  onSeconds: 0.25,
  offsets: [0, 0.4] as const,
  peak: 4.5,
  idle: 0.1,
  reducedPeak: 1.4,
  reducedPeriod: 1.6,
} as const;

let reduceFlashing = false;

/** Set through `setReduceFlashing` in game/photosensitivity. */
export function setBeaconReduced(value: boolean) {
  reduceFlashing = value;
}

/** Emissive intensity of one beacon lamp; `undefined` time means switched off. */
export function beaconIntensity(time: number | undefined, lamp: 0 | 1, reduced = reduceFlashing) {
  if (time === undefined || !Number.isFinite(time)) return BEACON.idle;
  if (reduced) {
    // A smooth, dim alternation: never a step, never above the reduced peak.
    const phase = (time / BEACON.reducedPeriod + lamp * 0.5) * Math.PI * 2;
    return BEACON.idle + (BEACON.reducedPeak - BEACON.idle) * (0.5 + 0.5 * Math.cos(phase));
  }
  const local = (((time - BEACON.offsets[lamp]) % BEACON.period) + BEACON.period) % BEACON.period;
  return local < BEACON.onSeconds ? BEACON.peak : BEACON.idle;
}
