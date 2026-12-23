import type { Vec3, WeatherState } from "../contracts";
import { clamp01, createRandom, smoothstep } from "./random";
import type { RandomSource } from "./random";

/**
 * One layer in the city bed. Layers are open-ended loops; one-shot sound cues
 * (gulls, trams, car horns) are scheduled on top by `AmbiencePlanner`.
 */
export type AmbienceLayerId =
  "river" | "street" | "traffic" | "crowd" | "gulls" | "rain" | "wind" | "fado";

export interface AmbienceLayerMix {
  readonly id: AmbienceLayerId;
  /** Linear gain in [0, 1]. */
  readonly gain: number;
}

export interface AmbienceContext {
  /** Local civil hour in [0, 24). */
  readonly timeOfDay: number;
  readonly weather: WeatherState;
  readonly inVehicle: boolean;
  readonly listener: Vec3;
  readonly heading?: number;
  /** Absolute speed, used for the wind layer. */
  readonly speedMps?: number;
  /** Nearest loaded river cell; null means the listener is inland. */
  readonly shore?: Vec3 | null;
  readonly crowdDensity?: number;
  /** Metres to the nearest street musician who is playing, if any is in earshot. */
  readonly buskerDistance?: number;
}

// Fall off smoothly across district boundaries. Window positions stay fixed
// as the player turns or walks past, unlike the diffuse night-time music.
const WINDOWS = [
  [544, -530],
  [577, -421],
  [417, -353],
  [703, -415],
  [337, -172],
] as const;
export function alfamaWindow({ listener, heading = 0 }: AmbienceContext) {
  let nearest = 78,
    pan = 0;
  if (listener.y > -100)
    for (const [x, z] of WINDOWS) {
      const dx = x - listener.x,
        dz = z - listener.z;
      const distance = Math.hypot(dx, dz, 6);
      if (distance >= nearest) continue;
      nearest = distance;
      pan = (dx * Math.cos(heading) - dz * Math.sin(heading)) / distance;
    }
  return { distance: nearest, pan, gain: 1 - smoothstep(8, 78, nearest) };
}
function baixaMarket({ listener }: AmbienceContext) {
  if (listener.y < -100) return 0;
  return 1 - smoothstep(135, 335, Math.hypot(listener.x + 87, listener.z + 320));
}

/** How loud a street musician `distance` metres away is, 0–1 (R7 C9). */
export function buskerLevel(distance: number | undefined) {
  if (distance === undefined || !Number.isFinite(distance)) return 0;
  return Math.pow(clamp01(1 - (distance - 3) / 42), 1.6);
}

export type AmbienceCueKind = "gull" | "tram-pass" | "horn" | "crowd-voice" | "fado-note";

export interface AmbienceCue {
  readonly kind: AmbienceCueKind;
  /** Absolute context time in seconds. */
  readonly at: number;
  readonly duration: number;
  readonly gain: number;
  /** Stereo position in [-1, 1]. */
  readonly pan: number;
  /** Metres from the listener, used for attenuation and air absorption. */
  readonly distance: number;
  readonly midi?: number;
  readonly variant?: "car" | "ferry" | "electrico" | "melody" | "bass";
}

const LAYER_ORDER: readonly AmbienceLayerId[] = [
  "river",
  "street",
  "traffic",
  "crowd",
  "gulls",
  "rain",
  "wind",
  "fado",
];

/** Daylight curve, zero before 06:00 and after 20:00. */
export function dayFactor(hour: number): number {
  const wrapped = ((hour % 24) + 24) % 24;
  return smoothstep(6, 8, wrapped) * (1 - smoothstep(18, 20.5, wrapped));
}

/** Alfama night curve, fully on between 22:00 and 04:00. */
export function nightFactor(hour: number): number {
  const wrapped = ((hour % 24) + 24) % 24;
  const shifted = wrapped < 6 ? wrapped + 24 : wrapped;
  return smoothstep(20, 22, shifted) * (1 - smoothstep(28, 30, shifted));
}

function rushFactor(hour: number): number {
  const morning = Math.exp(-((hour - 8.5) ** 2) / (2 * 1.3 ** 2));
  const evening = Math.exp(-((hour - 18.5) ** 2) / (2 * 1.4 ** 2));
  return Math.max(morning, evening);
}

function layerGain(
  id: AmbienceLayerId,
  context: AmbienceContext,
  values: {
    day: number;
    night: number;
    traffic: number;
    crowd: number;
    gulls: number;
    fado: number;
  },
): number {
  const rain = clamp01(context.weather.precipitation);
  const fog = clamp01(context.weather.fog);
  const inside = context.inVehicle ? 0.42 : 1;
  const river =
    context.shore === undefined
      ? 1
      : context.shore
        ? clamp01(
            1 -
              Math.hypot(
                context.shore.x - context.listener.x,
                context.shore.z - context.listener.z,
              ) /
                160,
          )
        : 0;
  switch (id) {
    case "river":
      return clamp01((0.5 + 0.12 * (1 - values.day)) * inside * river);
    case "street":
      return clamp01(
        (0.26 + values.traffic * 0.28 + 0.15 * values.day * baixaMarket(context)) * inside,
      );
    case "traffic":
      return clamp01((0.2 + values.traffic * 0.5) * (context.inVehicle ? 0.55 : 1));
    case "crowd":
      return clamp01(
        (0.1 + values.crowd * 0.6 + 0.26 * values.day * baixaMarket(context)) *
          inside *
          (context.crowdDensity ?? 1),
      );
    case "gulls":
      return clamp01(values.gulls * (1 - fog * 0.6) * inside * river);
    case "rain":
      return clamp01(rain * 0.7);
    case "wind":
      return clamp01(
        0.06 + ((context.speedMps ?? 0) / 45) * 0.34 + rain * 0.1 + 0.21 * river * inside,
      );
    case "fado":
      return clamp01(
        Math.max(
          values.fado * (context.shore === undefined ? 0.85 : 0.22),
          buskerLevel(context.buskerDistance) * 0.9,
          alfamaWindow(context).gain * (0.74 + 0.24 * values.fado),
        ) * (context.inVehicle ? 0.5 : 1),
      );
  }
}

/**
 * Pure mixer decision for the current hour, weather and vehicle state. Keeping
 * this pure makes the night/day and rain behaviour unit-testable without an
 * audio device.
 */
export function ambienceLayerMixes(context: AmbienceContext): readonly AmbienceLayerMix[] {
  const hour = ((context.timeOfDay % 24) + 24) % 24;
  const day = dayFactor(hour);
  const night = nightFactor(hour);
  const traffic = clamp01(
    0.22 + day * 0.4 + rushFactor(hour) * 0.32 - context.weather.precipitation * 0.12,
  );
  const crowd = clamp01(0.12 + day * 0.3 + night * 0.5);
  const gulls = clamp01(day * 0.92);
  const fado = clamp01(night * 0.9);
  const values = { day, night, traffic, crowd, gulls, fado };
  return LAYER_ORDER.map((id) => ({ id, gain: layerGain(id, context, values) }));
}

export function layerMix(mixes: readonly AmbienceLayerMix[], id: AmbienceLayerId): number {
  return mixes.find((mix) => mix.id === id)?.gain ?? 0;
}

export interface AmbiencePlannerOptions {
  /** Initial delay before the first gull, tram, horn or fado note. */
  readonly startDelaySeconds?: number;
  /** Maximum cues emitted by one `cues` call; protects against huge frame gaps. */
  readonly maxCuesPerCall?: number;
}

/**
 * Deterministic one-shot scheduler. Time is supplied by the caller (normally
 * `AudioContext.currentTime`) so the planner is testable with a plain number.
 * The stream is seeded; two planners with the same seed emit the same cues.
 */
export class AmbiencePlanner {
  private readonly gull: RandomSource;
  private readonly tram: RandomSource;
  private readonly horn: RandomSource;
  private readonly crowd: RandomSource;
  private readonly fado: RandomSource;
  private readonly startDelay: number;
  private readonly maxCues: number;
  private nextGull: number | null = null;
  private nextTram: number | null = null;
  private nextHorn: number | null = null;
  private nextCrowd: number | null = null;
  private nextFado: number | null = null;
  private fadoStep = 0;

  constructor(seed: string | number = 1, options: AmbiencePlannerOptions = {}) {
    this.gull = createRandom(seed).fork("gulls");
    this.tram = createRandom(seed).fork("tram");
    this.horn = createRandom(seed).fork("horns");
    this.crowd = createRandom(seed).fork("crowd");
    this.fado = createRandom(seed).fork("fado");
    this.startDelay = options.startDelaySeconds ?? 1.5;
    this.maxCues = options.maxCuesPerCall ?? 48;
    this.scheduleInitial();
  }

  private scheduleInitial(): void {
    const delay = this.startDelay;
    this.nextGull = delay + this.gull.between(0, 4);
    this.nextTram = delay + this.tram.between(6, 18);
    this.nextHorn = delay + this.horn.between(3, 9);
    this.nextCrowd = delay + this.crowd.between(0.5, 2);
    this.nextFado = delay + this.fado.between(0, 2);
  }

  private advance(now: number): void {
    if (this.nextGull === null || this.nextGull < now - 30) {
      this.nextGull = now + this.gull.between(0.5, 4);
    }
    if (this.nextTram === null || this.nextTram < now - 30) {
      this.nextTram = now + this.tram.between(4, 14);
    }
    if (this.nextHorn === null || this.nextHorn < now - 30) {
      this.nextHorn = now + this.horn.between(2, 8);
    }
    if (this.nextCrowd === null || this.nextCrowd < now - 30) {
      this.nextCrowd = now + this.crowd.between(0.5, 2);
    }
    if (this.nextFado === null || this.nextFado < now - 30) {
      this.nextFado = now + this.fado.between(0.1, 1);
    }
  }

  /**
   * Return every cue in `(now, now + horizon]` and advance the internal clocks.
   * Cues are sorted by time so callers can schedule them in order.
   */
  cues(now: number, horizon: number, context: AmbienceContext): readonly AmbienceCue[] {
    this.advance(now);
    const end = now + Math.max(0, horizon);
    const mixes = ambienceLayerMixes(context);
    const gullGain = layerMix(mixes, "gulls");
    const trafficGain = layerMix(mixes, "traffic");
    const crowdGain = layerMix(mixes, "crowd");
    const fadoGain = layerMix(mixes, "fado");
    const tramGain = 0.55 + 0.35 * dayFactor(context.timeOfDay);
    const cues: AmbienceCue[] = [];
    const push = (cue: AmbienceCue) => {
      if (cues.length < this.maxCues) cues.push(cue);
    };

    if (gullGain > 0.04) {
      let guard = 0;
      while ((this.nextGull ?? Infinity) <= end && guard < 8) {
        const start = this.nextGull ?? now;
        const count = 1 + Math.floor(this.gull.next() * 3);
        const pan = this.gull.between(-0.9, 0.9);
        const distance = this.gull.between(45, 150);
        for (let index = 0; index < count; index += 1) {
          push({
            kind: "gull",
            at: start + index * this.gull.between(0.16, 0.34),
            duration: this.gull.between(0.22, 0.4),
            gain: gullGain * this.gull.between(0.55, 0.95),
            pan,
            distance,
          });
        }
        this.nextGull = start + this.gull.between(2.6, 7.5) / Math.max(0.35, gullGain);
        guard += 1;
      }
    } else {
      this.nextGull = Math.max(this.nextGull ?? now, now + 2);
    }

    if (context.shore === undefined && (this.nextTram ?? Infinity) <= end) {
      const at = this.nextTram ?? now;
      push({
        kind: "tram-pass",
        at,
        duration: this.tram.between(8, 11),
        gain: tramGain,
        pan: this.tram.between(-0.75, 0.75),
        distance: this.tram.between(55, 110),
        variant: "electrico",
      });
      const day = dayFactor(context.timeOfDay);
      this.nextTram = at + (day > 0.2 ? this.tram.between(38, 65) : this.tram.between(70, 110));
    }

    if (trafficGain > 0.22 && (this.nextHorn ?? Infinity) <= end) {
      const at = this.nextHorn ?? now;
      const ferry = context.shore !== null && this.horn.chance(0.24);
      push({
        kind: "horn",
        at,
        duration: ferry ? 2.2 : 0.4,
        gain: trafficGain * (ferry ? 0.55 : 0.35),
        pan: this.horn.between(-0.8, 0.8),
        distance: ferry ? this.horn.between(160, 280) : this.horn.between(35, 90),
        variant: ferry ? "ferry" : "car",
      });
      this.nextHorn = at + (ferry ? this.horn.between(16, 28) : this.horn.between(6, 18));
    } else if (trafficGain <= 0.22) {
      this.nextHorn = Math.max(this.nextHorn ?? now, now + 5);
    }

    if (crowdGain > 0.1 && (this.nextCrowd ?? Infinity) <= end) {
      let guard = 0;
      while ((this.nextCrowd ?? Infinity) <= end && guard < 6) {
        const at = this.nextCrowd ?? now;
        push({
          kind: "crowd-voice",
          at,
          duration: this.crowd.between(0.18, 0.55),
          gain: crowdGain * this.crowd.between(0.2, 0.45),
          pan: this.crowd.between(-0.9, 0.9),
          distance: this.crowd.between(15, 55),
        });
        this.nextCrowd =
          at +
          this.crowd.between(1.2, 4.2) / (1 + baixaMarket(context) * dayFactor(context.timeOfDay));
        guard += 1;
      }
    }

    if (fadoGain > 0.03) {
      const room = alfamaWindow(context);
      const windowAudible = room.gain > Math.max(0.05, buskerLevel(context.buskerDistance));
      const pan = windowAudible ? room.pan : 0.3;
      let guard = 0;
      while ((this.nextFado ?? Infinity) <= end && guard < 8) {
        const at = this.nextFado ?? now;
        const step = this.fadoStep;
        const motif = [62, 65, 69, 72, 70, 69, 67, 69, 62, 65, 69, 74, 72, 69, 67, 65];
        const midi = motif[step % motif.length] ?? 62;
        push({
          kind: "fado-note",
          at,
          duration: this.fado.between(0.9, 1.5),
          gain: fadoGain * this.fado.between(0.24, 0.42),
          pan: windowAudible ? pan : pan + this.fado.between(-0.12, 0.12),
          distance: windowAudible
            ? room.distance
            : context.buskerDistance !== undefined && buskerLevel(context.buskerDistance) > 0.05
              ? Math.max(3, context.buskerDistance)
              : this.fado.between(18, 42),
          midi,
          variant: "melody",
        });
        if (step % 8 === 0) {
          const roots = [50, 43, 46, 45];
          const root = roots[Math.floor(step / 8) % roots.length] ?? 50;
          push({
            kind: "fado-note",
            at,
            duration: 1.6,
            gain: fadoGain * 0.28,
            pan,
            distance: windowAudible ? room.distance : 24,
            midi: root,
            variant: "bass",
          });
          for (const offset of [0, 3, 7]) {
            push({
              kind: "fado-note",
              at: at + 0.02,
              duration: 1.4,
              gain: fadoGain * 0.14,
              pan,
              distance: windowAudible ? room.distance : 24,
              midi: root + 12 + offset,
              variant: "melody",
            });
          }
        }
        this.fadoStep = step + 1;
        this.nextFado = at + this.fado.between(0.4, 0.52);
        guard += 1;
      }
    } else {
      this.nextFado = Math.max(this.nextFado ?? now, now + 2);
    }

    cues.sort((a, b) => a.at - b.at);
    return cues;
  }
}
