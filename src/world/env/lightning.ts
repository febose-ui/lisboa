/**
 * Storm lightning (R5.6). Strikes come every few seconds in a full storm and
 * never in lighter rain. Each strike is a short run of return strokes: the
 * scene and the cloud deck light for a frame or two, then fall back.
 *
 * Every stroke start passes a flash gate, so no source exceeds the
 * photosensitivity limit of three flashes in any one second (R16.2). With
 * reduced flashing a strike becomes one slow, dim brightening instead.
 */

export interface FlashGate {
  /** Called once per stroke start, in time order. */
  allow(now: number): boolean;
  reduced(): boolean;
}

export const LIGHTNING = {
  /** Seconds between strikes at full storm strength; weaker storms wait longer. */
  minGap: 4,
  maxGap: 14,
  /** Stroke start offsets within one strike. */
  strokes: [0, 0.19] as readonly number[],
  /** Decay time constant of a stroke, seconds. */
  decay: 0.045,
  /** Stroke peak, in units of the clear-day sky fill. */
  peak: 2.6,
  /** Reduced flashing: a single raised-cosine swell. */
  reducedPeak: 0.45,
  reducedSeconds: 1.2,
};

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** 0 outside storms, 1 under a full storm deck in heavy rain. */
export function stormStrength(cloudCover: number, precipitation: number) {
  return smoothstep(0.85, 1, precipitation) * smoothstep(0.9, 1, cloudCover);
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A sliding one-second window that admits at most `perSecond` starts. */
export function slidingFlashGate(perSecond = 3, reduced: () => boolean = () => false): FlashGate {
  const starts: number[] = [];
  return {
    allow(now: number) {
      while (starts.length && now - starts[0]! >= 1) starts.shift();
      if (starts.length >= perSecond) return false;
      starts.push(now);
      return true;
    },
    reduced,
  };
}

export interface LightningState {
  /** Extra sky light this frame, in clear-day sky-fill units. */
  readonly flash: number;
  /** Azimuth of the current strike in radians, for directional effects. */
  readonly azimuth: number;
  /** Strikes started so far. */
  readonly strikes: number;
}

export function createLightning(seed = 0x5eed) {
  const random = mulberry32(seed);
  let next = Number.POSITIVE_INFINITY;
  let strokes: number[] = [];
  // Admitted stroke starts that are still glowing.
  const admitted: number[] = [];
  let swell = Number.NEGATIVE_INFINITY;
  let azimuth = 0;
  let strikes = 0;
  let last = Number.NEGATIVE_INFINITY;

  function gap(storm: number) {
    const base = LIGHTNING.minGap + random() * (LIGHTNING.maxGap - LIGHTNING.minGap);
    return base / Math.max(0.25, storm);
  }

  return {
    /** Start a strike on the next update in a storm (QA captures). */
    strike() {
      next = Number.NEGATIVE_INFINITY;
    },
    update(now: number, storm: number, gate: FlashGate): LightningState {
      // A rewound or paused clock never replays strikes.
      if (now < last) next = Number.POSITIVE_INFINITY;
      last = now;
      if (storm < 0.05) {
        next = Number.POSITIVE_INFINITY;
        strokes = [];
        admitted.length = 0;
        swell = Number.NEGATIVE_INFINITY;
        return { flash: 0, azimuth, strikes };
      }
      if (next === Number.POSITIVE_INFINITY) next = now + gap(storm) * 0.5;
      if (now >= next) {
        strikes++;
        azimuth = random() * Math.PI * 2;
        if (gate.reduced()) {
          strokes = [];
          swell = now;
        } else {
          strokes = LIGHTNING.strokes.map((offset) => now + offset);
          swell = Number.NEGATIVE_INFINITY;
        }
        next = now + gap(storm);
      }
      let flash = 0;
      // Strokes are admitted by the gate when they start, in time order.
      while (strokes.length && strokes[0]! <= now) {
        const start = strokes.shift()!;
        if (gate.allow(start)) admitted.push(start);
      }
      for (let index = admitted.length - 1; index >= 0; index--) {
        const age = now - admitted[index]!;
        if (age > LIGHTNING.decay * 8) {
          admitted.splice(index, 1);
          continue;
        }
        flash += LIGHTNING.peak * Math.exp(-age / LIGHTNING.decay);
      }
      const into = now - swell;
      if (into >= 0 && into <= LIGHTNING.reducedSeconds)
        flash +=
          LIGHTNING.reducedPeak *
          0.5 *
          (1 - Math.cos((2 * Math.PI * into) / LIGHTNING.reducedSeconds));
      return { flash: flash * Math.min(1, storm * 1.5), azimuth, strikes };
    },
  };
}
