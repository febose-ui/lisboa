import type { Vec2, Vec3, WorldChunk } from "../contracts";
import { nearestRoad } from "../game/placement";
import { clamp, clamp01, createRandom } from "./random";
import { applyEnvelope, createNoiseBuffer } from "./synth";

/**
 * Short original procedural feedback sounds and the gait-driven footsteps.
 * Every sound is synthesised from oscillators and seeded noise at call time;
 * there are no audio files and no external samples.
 */
export type AudioCueName =
  | "mission-start"
  | "mission-complete"
  | "mission-failed"
  | "objective"
  | "busted"
  | "door"
  | "lift-doors"
  | "lift-ding"
  | "tram-door"
  | "ui-click"
  | "ui-confirm"
  | "photo"
  | "reload"
  | "empty"
  | "rain-start"
  | "rain-stop"
  | "wind-gust";

export type FootstepSurface = "calcada" | "asphalt" | "grass" | "interior";
export type RideHumKind = "lift" | "funicular" | "tram" | "ferry";

export interface CueOptions {
  readonly gain?: number;
  readonly pan?: number;
  /** Base time; defaults to the context's current time plus a few milliseconds. */
  readonly at?: number;
}

const noiseCache = new WeakMap<BaseAudioContext, Record<"white" | "pink" | "brown", AudioBuffer>>();

function noiseFor(context: BaseAudioContext, color: "white" | "pink" | "brown"): AudioBuffer {
  let buffers = noiseCache.get(context);
  if (!buffers) {
    buffers = {
      white: createNoiseBuffer(context, 1, "white", "cue-white"),
      pink: createNoiseBuffer(context, 1, "pink", "cue-pink"),
      brown: createNoiseBuffer(context, 1, "brown", "cue-brown"),
    };
    noiseCache.set(context, buffers);
  }
  return buffers[color];
}

function output(context: BaseAudioContext, destination: AudioNode, pan: number): GainNode {
  const level = context.createGain();
  level.gain.value = 1;
  if (pan === 0) {
    level.connect(destination);
    return level;
  }
  const panner = context.createStereoPanner();
  panner.pan.value = clamp(pan, -1, 1);
  level.connect(panner).connect(destination);
  return level;
}

function tone(
  context: BaseAudioContext,
  destination: AudioNode,
  options: {
    at: number;
    frequency: number;
    endFrequency?: number;
    type?: OscillatorType;
    peak: number;
    attack?: number;
    decay: number;
    detune?: number;
  },
): void {
  const oscillator = context.createOscillator();
  oscillator.type = options.type ?? "sine";
  oscillator.frequency.setValueAtTime(options.frequency, options.at);
  if (options.endFrequency !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(1, options.endFrequency),
      options.at + Math.max(0.02, options.decay),
    );
  }
  if (options.detune) oscillator.detune.value = options.detune;
  const attack = options.attack ?? 0.004;
  const gain = context.createGain();
  applyEnvelope(gain.gain, options.at, options.peak, attack, options.decay);
  oscillator.connect(gain).connect(destination);
  oscillator.start(options.at);
  oscillator.stop(options.at + attack + options.decay + 0.1);
}

function burst(
  context: BaseAudioContext,
  destination: AudioNode,
  options: {
    at: number;
    color: "white" | "pink" | "brown";
    filterType: BiquadFilterType;
    frequency: number;
    endFrequency?: number;
    q?: number;
    peak: number;
    attack?: number;
    decay: number;
    offset?: number;
    seed: string;
  },
): void {
  const source = context.createBufferSource();
  source.buffer = noiseFor(context, options.color);
  const filter = context.createBiquadFilter();
  filter.type = options.filterType;
  filter.frequency.setValueAtTime(options.frequency, options.at);
  if (options.endFrequency !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(20, options.endFrequency),
      options.at + Math.max(0.02, options.decay),
    );
  }
  filter.Q.value = options.q ?? 0.8;
  const gain = context.createGain();
  applyEnvelope(gain.gain, options.at, options.peak, options.attack ?? 0.003, options.decay);
  source.connect(filter).connect(gain).connect(destination);
  const offset = clamp(options.offset ?? 0, 0, 0.9);
  source.start(options.at, offset, options.decay + 0.08);
  source.stop(options.at + options.decay + 0.12);
}

function chime(
  context: BaseAudioContext,
  destination: AudioNode,
  at: number,
  notes: readonly number[],
  spacing: number,
  peak: number,
  decay: number,
  type: OscillatorType = "triangle",
  pan = 0,
): void {
  notes.forEach((frequency, index) => {
    const noteAt = at + index * spacing;
    const level = output(context, destination, pan + (index % 2 === 0 ? -0.08 : 0.08));
    tone(context, level, { at: noteAt, frequency, type, peak, attack: 0.008, decay });
    tone(context, level, {
      at: noteAt,
      frequency: frequency * 2.004,
      peak: peak * 0.22,
      attack: 0.006,
      decay: decay * 0.6,
    });
  });
}

function shuffle(context: BaseAudioContext, destination: AudioNode, at: number): void {
  burst(context, destination, {
    at,
    color: "white",
    filterType: "bandpass",
    frequency: 2100,
    q: 1.4,
    peak: 0.5,
    attack: 0.002,
    decay: 0.018,
    offset: 0.12,
    seed: "ui-click",
  });
  tone(context, destination, {
    at,
    frequency: 760,
    endFrequency: 520,
    type: "triangle",
    peak: 0.24,
    attack: 0.002,
    decay: 0.03,
  });
}

/**
 * Play one cue into `destination` (normally the audio system's master bus).
 * One-shots free themselves when their envelopes and oscillators stop.
 */
export function playCue(
  context: BaseAudioContext,
  destination: AudioNode,
  name: AudioCueName,
  options: CueOptions = {},
): void {
  const at = options.at ?? context.currentTime + 0.005;
  const gain = options.gain ?? 1;
  const out = output(context, destination, options.pan ?? 0);
  const level = out;

  switch (name) {
    case "mission-start":
      chime(context, level, at, [440, 554.37, 659.25], 0.11, 0.11 * gain, 0.5, "triangle");
      break;
    case "mission-complete":
      chime(context, level, at, [440, 554.37, 659.25, 880], 0.13, 0.115 * gain, 0.75, "triangle");
      tone(context, level, {
        at: at + 0.52,
        frequency: 110,
        type: "sine",
        peak: 0.16 * gain,
        attack: 0.01,
        decay: 0.5,
      });
      tone(context, level, {
        at: at + 0.52,
        frequency: 659.25,
        type: "sine",
        peak: 0.06 * gain,
        attack: 0.01,
        decay: 0.9,
      });
      break;
    case "mission-failed":
      chime(
        context,
        level,
        at,
        [329.63, 261.63, 220, 164.81],
        0.16,
        0.105 * gain,
        0.55,
        "sawtooth",
      );
      tone(context, level, {
        at: at + 0.1,
        frequency: 55,
        type: "sine",
        peak: 0.15 * gain,
        attack: 0.02,
        decay: 0.9,
      });
      break;
    case "objective":
      chime(context, level, at, [880, 1108.73], 0.09, 0.14 * gain, 0.36, "sine");
      break;
    case "busted":
      chime(context, level, at, [392, 311.13], 0.22, 0.12 * gain, 0.42, "square");
      tone(context, level, {
        at,
        frequency: 98,
        endFrequency: 62,
        type: "sawtooth",
        peak: 0.1 * gain,
        attack: 0.01,
        decay: 0.5,
      });
      break;
    case "door":
      tone(context, level, {
        at,
        frequency: 118,
        endFrequency: 54,
        type: "sine",
        peak: 0.66 * gain,
        attack: 0.004,
        decay: 0.13,
      });
      burst(context, level, {
        at,
        color: "brown",
        filterType: "bandpass",
        frequency: 420,
        q: 1.1,
        peak: 0.44 * gain,
        decay: 0.08,
        offset: 0.25,
        seed: "door",
      });
      tone(context, level, {
        at: at + 0.01,
        frequency: 620,
        type: "triangle",
        peak: 0.08 * gain,
        attack: 0.002,
        decay: 0.05,
      });
      break;
    case "lift-doors":
      burst(context, level, {
        at,
        color: "white",
        filterType: "bandpass",
        frequency: 2300,
        endFrequency: 1500,
        q: 0.9,
        peak: 0.055 * gain,
        attack: 0.05,
        decay: 0.34,
        offset: 0.05,
        seed: "lift-hiss",
      });
      tone(context, level, {
        at,
        frequency: 164,
        endFrequency: 142,
        type: "triangle",
        peak: 0.045 * gain,
        attack: 0.05,
        decay: 0.32,
      });
      tone(context, level, {
        at: at + 0.38,
        frequency: 96,
        endFrequency: 58,
        type: "sine",
        peak: 0.18 * gain,
        attack: 0.004,
        decay: 0.16,
      });
      tone(context, level, {
        at: at + 0.38,
        frequency: 540,
        type: "square",
        peak: 0.03 * gain,
        attack: 0.002,
        decay: 0.08,
      });
      break;
    case "lift-ding":
      chime(context, level, at, [880, 1318.51], 0.17, 0.115 * gain, 0.65, "sine");
      break;
    case "tram-door":
      burst(context, level, {
        at,
        color: "white",
        filterType: "bandpass",
        frequency: 1900,
        q: 0.8,
        peak: 0.09 * gain,
        attack: 0.035,
        decay: 0.28,
        offset: 0.3,
        seed: "tram-door",
      });
      tone(context, level, {
        at: at + 0.05,
        frequency: 523.25,
        type: "triangle",
        peak: 0.14 * gain,
        attack: 0.01,
        decay: 0.42,
      });
      tone(context, level, {
        at: at + 0.05,
        frequency: 784,
        type: "sine",
        peak: 0.08 * gain,
        attack: 0.01,
        decay: 0.3,
      });
      break;
    case "ui-click":
      shuffle(context, level, at);
      break;
    case "ui-confirm":
      chime(context, level, at, [659.25, 987.77], 0.075, 0.15 * gain, 0.22, "sine");
      break;
    case "photo":
      burst(context, level, {
        at,
        color: "white",
        filterType: "bandpass",
        frequency: 2400,
        q: 2.2,
        peak: 0.95 * gain,
        attack: 0.002,
        decay: 0.025,
        offset: 0.1,
        seed: "shutter-a",
      });
      burst(context, level, {
        at: at + 0.065,
        color: "white",
        filterType: "bandpass",
        frequency: 1500,
        q: 1.8,
        peak: 0.55 * gain,
        attack: 0.002,
        decay: 0.04,
        offset: 0.45,
        seed: "shutter-b",
      });
      tone(context, level, {
        at: at + 0.01,
        frequency: 180,
        endFrequency: 280,
        type: "triangle",
        peak: 0.3 * gain,
        attack: 0.01,
        decay: 0.09,
      });
      break;
    case "reload":
      burst(context, level, {
        at,
        color: "white",
        filterType: "bandpass",
        frequency: 1700,
        q: 2,
        peak: 0.36 * gain,
        attack: 0.002,
        decay: 0.035,
        offset: 0.2,
        seed: "reload-a",
      });
      tone(context, level, {
        at,
        frequency: 320,
        type: "square",
        peak: 0.14 * gain,
        attack: 0.002,
        decay: 0.03,
      });
      burst(context, level, {
        at: at + 0.16,
        color: "white",
        filterType: "bandpass",
        frequency: 2300,
        q: 2.4,
        peak: 0.42 * gain,
        attack: 0.002,
        decay: 0.03,
        offset: 0.6,
        seed: "reload-b",
      });
      tone(context, level, {
        at: at + 0.16,
        frequency: 460,
        type: "square",
        peak: 0.15 * gain,
        attack: 0.002,
        decay: 0.025,
      });
      break;
    case "empty":
      burst(context, level, {
        at,
        color: "white",
        filterType: "bandpass",
        frequency: 2900,
        q: 3,
        peak: 0.7 * gain,
        attack: 0.002,
        decay: 0.02,
        offset: 0.7,
        seed: "empty",
      });
      tone(context, level, {
        at,
        frequency: 410,
        type: "square",
        peak: 0.22 * gain,
        attack: 0.002,
        decay: 0.022,
      });
      break;
    case "rain-start":
      burst(context, level, {
        at,
        color: "pink",
        filterType: "highpass",
        frequency: 1100,
        q: 0.5,
        peak: 0.19 * gain,
        attack: 0.7,
        decay: 1.2,
        offset: 0.1,
        seed: "rain-start",
      });
      burst(context, level, {
        at: at + 0.25,
        color: "white",
        filterType: "bandpass",
        frequency: 3800,
        q: 0.6,
        peak: 0.08 * gain,
        attack: 0.5,
        decay: 1.0,
        offset: 0.4,
        seed: "rain-start-hiss",
      });
      break;
    case "rain-stop":
      burst(context, level, {
        at,
        color: "pink",
        filterType: "highpass",
        frequency: 1300,
        q: 0.5,
        peak: 0.19 * gain,
        attack: 0.15,
        decay: 1.6,
        offset: 0.2,
        seed: "rain-stop",
      });
      break;
    case "wind-gust":
      burst(context, level, {
        at,
        color: "pink",
        filterType: "bandpass",
        frequency: 460,
        endFrequency: 1150,
        q: 1.3,
        peak: 0.16 * gain,
        attack: 0.8,
        decay: 1.3,
        offset: 0.3,
        seed: "wind-gust",
      });
      tone(context, level, {
        at,
        frequency: 190,
        endFrequency: 140,
        type: "sine",
        peak: 0.025 * gain,
        attack: 0.6,
        decay: 1.4,
      });
      break;
  }
  if (options.pan === undefined || options.pan === 0) {
    // Already connected directly to the destination.
  }
}

export interface FootstepOptions {
  readonly gain?: number;
  readonly pan?: number;
  readonly run?: boolean;
  readonly seed?: string | number;
  readonly at?: number;
}

/** One heel strike on a Lisbon street material. */
export function playFootstep(
  context: BaseAudioContext,
  destination: AudioNode,
  surface: FootstepSurface,
  options: FootstepOptions = {},
): void {
  const random = createRandom(options.seed ?? `step-${surface}`);
  const at = options.at ?? context.currentTime + 0.004;
  const run = options.run ?? false;
  const baseGain = (options.gain ?? 1) * (run ? 1 : 0.74) * 6;
  const out = output(context, destination, options.pan ?? 0);
  const pitch = 0.94 + random.next() * 0.12;
  const offset = random.next() * 0.7;
  const level = baseGain * (0.88 + random.next() * 0.18);

  if (surface === "grass") {
    burst(context, out, {
      at,
      color: "pink",
      filterType: "bandpass",
      frequency: 1750 * pitch,
      endFrequency: 1200 * pitch,
      q: 0.6,
      peak: 0.13 * level,
      attack: 0.012,
      decay: 0.1,
      offset,
      seed: "grass",
    });
    tone(context, out, {
      at,
      frequency: 72 * pitch,
      endFrequency: 48,
      type: "sine",
      peak: 0.07 * level,
      attack: 0.008,
      decay: 0.07,
    });
    return;
  }

  if (surface === "asphalt") {
    burst(context, out, {
      at,
      color: "pink",
      filterType: "bandpass",
      frequency: 820 * pitch,
      q: 0.9,
      peak: 0.2 * level,
      attack: 0.003,
      decay: 0.055,
      offset,
      seed: "asphalt",
    });
    tone(context, out, {
      at,
      frequency: 112 * pitch,
      endFrequency: 62,
      type: "sine",
      peak: 0.15 * level,
      attack: 0.003,
      decay: 0.065,
    });
    return;
  }

  if (surface === "interior") {
    burst(context, out, {
      at,
      color: "white",
      filterType: "bandpass",
      frequency: 2600 * pitch,
      q: 1.7,
      peak: 0.17 * level,
      attack: 0.002,
      decay: 0.04,
      offset,
      seed: "interior",
    });
    tone(context, out, {
      at,
      frequency: 1480 * pitch,
      type: "sine",
      peak: 0.045 * level,
      attack: 0.002,
      decay: 0.16,
    });
    tone(context, out, {
      at,
      frequency: 138 * pitch,
      endFrequency: 74,
      type: "sine",
      peak: 0.13 * level,
      attack: 0.002,
      decay: 0.075,
    });
    return;
  }

  // Calçada portuguesa: bright limestone setts with a short ring.
  burst(context, out, {
    at,
    color: "white",
    filterType: "bandpass",
    frequency: 2150 * pitch,
    q: 1.6,
    peak: 0.19 * level,
    attack: 0.002,
    decay: 0.048,
    offset,
    seed: "calcada",
  });
  tone(context, out, {
    at,
    frequency: 1620 * pitch,
    type: "sine",
    peak: 0.05 * level,
    attack: 0.002,
    decay: 0.055,
  });
  tone(context, out, {
    at,
    frequency: 142 * pitch,
    endFrequency: 76,
    type: "sine",
    peak: 0.14 * level,
    attack: 0.003,
    decay: 0.06,
  });
}

function pointInRing(point: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > point.z !== b.z > point.z) {
      const x = ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

const GRASS_LANDUSE = new Set([
  "grass",
  "meadow",
  "forest",
  "scrub",
  "garden",
  "recreation_ground",
  "village_green",
  "park",
]);
const GRASS_NATURAL = new Set(["grass", "wood", "scrub", "heath"]);
const GRASS_LEISURE = new Set(["park", "garden", "pitch", "playground", "golf_course"]);

function isGrassArea(tags: Readonly<Record<string, string>>): boolean {
  return (
    GRASS_LANDUSE.has(tags.landuse ?? "") ||
    GRASS_NATURAL.has(tags.natural ?? "") ||
    GRASS_LEISURE.has(tags.leisure ?? "")
  );
}

export interface SurfaceProbe {
  readonly position: Vec3;
  readonly interior?: string;
  /** Loaded chunks, for mapped grass areas and road proximity. */
  readonly chunks?: Iterable<WorldChunk>;
  readonly surfaces?: { at(x: number, z: number): "asphalt" | "stone" } | null;
}

/**
 * Pick the footstep material for a world position: interior stone indoors,
 * mapped grass areas, calçada setts where the road grid says stone, asphalt
 * on a carriageway and calçada for any other Lisbon pavement.
 */
export function resolveFootstepSurface(probe: SurfaceProbe): FootstepSurface {
  if (probe.interior && probe.interior !== "outside") return "interior";
  const point = { x: probe.position.x, z: probe.position.z };
  if (probe.chunks) {
    for (const chunk of probe.chunks) {
      const b = chunk.bounds;
      if (point.x < b.minX || point.x > b.maxX || point.z < b.minZ || point.z > b.maxZ) continue;
      for (const area of chunk.landuse) {
        if (!isGrassArea(area.tags)) continue;
        if (pointInRing(point, area.footprint.outer)) return "grass";
      }
    }
  }
  if (probe.surfaces?.at(point.x, point.z) === "stone") return "calcada";
  if (probe.chunks && nearestRoad(probe.chunks, point, { maxDistance: 2.2 })) return "asphalt";
  return "calcada";
}

export interface GaitSample {
  /** Locomotion cycle phase in [0, 1); zero is left heel landing. */
  readonly phase: number;
  readonly clip: string;
  readonly grounded: boolean;
  readonly speed: number;
  readonly surface: FootstepSurface;
}

export interface FootstepEvent {
  readonly surface: FootstepSurface;
  readonly run: boolean;
  readonly gain: number;
  readonly index: number;
}

/**
 * Pure heel-strike detector over the animation cycle. The first active sample
 * only seeds the phase so starting to walk never fires a phantom step, and a
 * phase jump (teleport, respawn) is ignored instead of firing a burst.
 */
export class FootstepPlanner {
  private previousPhase: number | null = null;
  private wasActive = false;
  private steps = 0;

  reset(): void {
    this.previousPhase = null;
    this.wasActive = false;
  }

  sample(frame: GaitSample): readonly FootstepEvent[] {
    const active =
      frame.grounded && (frame.clip === "walk" || frame.clip === "run") && frame.speed > 0.15;
    if (!active) {
      this.previousPhase = null;
      this.wasActive = false;
      return [];
    }
    const phase = ((frame.phase % 1) + 1) % 1;
    if (!this.wasActive || this.previousPhase === null) {
      this.previousPhase = phase;
      this.wasActive = true;
      return [];
    }
    const delta = (((phase - this.previousPhase) % 1) + 1) % 1;
    this.previousPhase = phase;
    if (delta <= 0 || delta > 0.6) return [];
    const start = (((phase - delta) % 1) + 1) % 1;
    const end = start + delta;
    let strikes = 0;
    if (start < 0.5 && end >= 0.5) strikes += 1;
    if (end >= 1) strikes += 1;
    if (strikes === 0) return [];
    const run = frame.clip === "run";
    const gain = clamp((run ? 1 : 0.72) * (0.75 + clamp(frame.speed / 6, 0, 0.35)), 0.5, 1.15);
    const events: FootstepEvent[] = [];
    for (let hit = 0; hit < Math.min(strikes, 2); hit += 1) {
      this.steps += 1;
      events.push({ surface: frame.surface, run, gain, index: this.steps });
    }
    return events;
  }
}

/** Continuous electric/cable hum while riding the Santa Justa lift or a funicular. */
export class RideHum {
  private readonly context: BaseAudioContext;
  private readonly out: GainNode;
  private readonly source: OscillatorNode;
  private readonly overtone: OscillatorNode;
  private readonly filter: BiquadFilterNode;
  private readonly noise: AudioBufferSourceNode;
  private readonly noiseFilter: BiquadFilterNode;
  private readonly noiseGain: GainNode;
  private disposed = false;

  constructor(context: BaseAudioContext, destination: AudioNode) {
    this.context = context;
    this.out = context.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);

    this.source = context.createOscillator();
    this.source.type = "triangle";
    this.source.frequency.value = 64;
    this.filter = context.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 280;
    this.filter.Q.value = 0.8;
    const toneGain = context.createGain();
    toneGain.gain.value = 0.5;
    this.source.connect(this.filter).connect(toneGain).connect(this.out);

    this.overtone = context.createOscillator();
    this.overtone.type = "sawtooth";
    this.overtone.frequency.value = 96;
    const overtoneGain = context.createGain();
    overtoneGain.gain.value = 0.12;
    this.overtone.connect(overtoneGain).connect(this.out);

    this.noise = context.createBufferSource();
    this.noise.buffer = noiseFor(context, "brown");
    this.noise.loop = true;
    this.noiseFilter = context.createBiquadFilter();
    this.noiseFilter.type = "bandpass";
    this.noiseFilter.frequency.value = 150;
    this.noiseFilter.Q.value = 0.9;
    this.noiseGain = context.createGain();
    this.noiseGain.gain.value = 0.3;
    this.noise.connect(this.noiseFilter).connect(this.noiseGain).connect(this.out);

    const now = context.currentTime;
    this.source.start(now);
    this.overtone.start(now);
    this.noise.start(now);
  }

  /** Fade to the requested hum; `null` or zero intensity fades to silence. */
  set(kind: RideHumKind | null, intensity = 1): void {
    if (this.disposed) return;
    const now = this.context.currentTime;
    const level = kind === null ? 0 : clamp01(intensity);
    const profiles: Record<
      RideHumKind,
      { base: number; overtone: number; cutoff: number; peak: number }
    > = {
      lift: { base: 118, overtone: 176, cutoff: 420, peak: 0.085 },
      funicular: { base: 66, overtone: 99, cutoff: 300, peak: 0.16 },
      tram: { base: 52, overtone: 78, cutoff: 240, peak: 0.12 },
      ferry: { base: 42, overtone: 63, cutoff: 210, peak: 0.135 },
    };
    if (kind !== null) {
      const profile = profiles[kind];
      this.source.frequency.setTargetAtTime(profile.base, now, 0.25);
      this.overtone.frequency.setTargetAtTime(profile.overtone, now, 0.25);
      this.filter.frequency.setTargetAtTime(profile.cutoff, now, 0.25);
      this.out.gain.setTargetAtTime(profile.peak * level, now, 0.3);
      this.noiseGain.gain.setTargetAtTime(kind === "funicular" ? 0.5 : 0.3, now, 0.25);
    } else {
      this.out.gain.setTargetAtTime(0, now, 0.35);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const source of [this.source, this.overtone, this.noise]) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      source.disconnect();
    }
    this.filter.disconnect();
    this.noiseFilter.disconnect();
    this.noiseGain.disconnect();
    this.out.disconnect();
  }
}
