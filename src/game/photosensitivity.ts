/**
 * Photosensitivity limits (R16.2). A flash is a rise above half of a light's
 * peak followed by a fall. No flashing source may exceed three flashes in
 * any one-second window. "Reduce flashing" swaps flashes for slow, dim
 * pulses. Lightning and police beacons share these rules.
 */
import { setBeaconReduced } from "../vehicles/beacon";

export const MAX_FLASHES_PER_SECOND = 3;

let reduceFlashing = false;

/** One switch for every flashing source: police beacons and lightning. */
export function setReduceFlashing(value: boolean) {
  reduceFlashing = value;
  setBeaconReduced(value);
}

export function reducedFlashing() {
  return reduceFlashing;
}

/** Counts flashes (rises through half the peak) in each one-second window of
 * a uniformly sampled signal and returns the worst window. */
export function worstFlashesPerSecond(samples: readonly number[], sampleRate: number) {
  const peak = Math.max(...samples);
  const floor = Math.min(...samples);
  const half = floor + (peak - floor) / 2;
  const rises: number[] = [];
  for (let index = 1; index < samples.length; index++)
    if (samples[index - 1]! < half && samples[index]! >= half) rises.push(index);
  let worst = 0;
  for (let start = 0, end = 0; end < rises.length; end++) {
    // Whole samples avoid floating-point drift at the window edge.
    while (rises[end]! - rises[start]! >= sampleRate) start++;
    worst = Math.max(worst, end - start + 1);
  }
  return worst;
}

/** Gate for discrete flashes such as lightning: at most `maxPerSecond`
 * flash starts in any sliding one-second window. */
export function createFlashLimiter(maxPerSecond = MAX_FLASHES_PER_SECOND) {
  const starts: number[] = [];
  return {
    allow(now: number) {
      while (starts.length && now - starts[0]! >= 1) starts.shift();
      if (starts.length >= maxPerSecond) return false;
      starts.push(now);
      return true;
    },
    reset() {
      starts.length = 0;
    },
  };
}
