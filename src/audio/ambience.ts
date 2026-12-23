import type { AmbienceContext, AmbienceCue, AmbienceLayerId } from "./ambience-plan";
import { AmbiencePlanner, ambienceLayerMixes } from "./ambience-plan";
import { clamp, clamp01, midiToFrequency } from "./random";
import {
  applyEnvelope,
  createCueOutput,
  createImpulseResponse,
  createNoiseBuffer,
  createPanner,
  noiseSource,
  setPannerPosition,
} from "./synth";
import type { Vec3 } from "../contracts";

interface LayerVoice {
  readonly gain: GainNode;
  readonly panner: PannerNode;
  readonly offset: Vec3;
}

export interface AmbienceOptions {
  readonly seed?: string | number;
  readonly origin?: Vec3;
  readonly anchors?: Partial<Record<AmbienceLayerId, Vec3>>;
}

const REVERB_SECONDS = 2.4;

/**
 * Output calibration from the normalised mixer gain to the measured bed level.
 * Rain was +15 dB over the whole clear bed before this trim; it is now a
 * background wash that can be raised by the mixer without overwhelming it.
 */
const LAYER_TRIM: Readonly<Record<AmbienceLayerId, number>> = {
  river: 1,
  street: 1,
  traffic: 1,
  crowd: 1,
  gulls: 1,
  rain: 0.24,
  wind: 0.7,
  fado: 0.68,
};

/**
 * The continuous Lisbon bed: river wash, street hiss, traffic rumble, crowd,
 * gulls, rain, wind and a night fado guitar. All sources are procedural.
 */
export class Ambience {
  private readonly context: AudioContext;
  private readonly planner: AmbiencePlanner;
  private readonly layers = new Map<AmbienceLayerId, LayerVoice>();
  private readonly offsets = new Map<AmbienceLayerId, Vec3>();
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly oscillators: OscillatorNode[] = [];
  private readonly bus: GainNode;
  private readonly send: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly wet: GainNode;
  private readonly voiceNoise: AudioBuffer;
  private readonly rumbleNoise: AudioBuffer;
  private disposed = false;

  constructor(context: AudioContext, destination: GainNode, options: AmbienceOptions = {}) {
    this.context = context;
    this.planner = new AmbiencePlanner(options.seed ?? "lisboa-ambience");
    this.bus = context.createGain();
    this.bus.gain.value = 0.9;
    this.bus.connect(destination);

    this.send = context.createGain();
    this.send.gain.value = 0.22;
    this.convolver = context.createConvolver();
    this.convolver.buffer = createImpulseResponse(context, REVERB_SECONDS, "lisboa-ir");
    this.wet = context.createGain();
    this.wet.gain.value = 0.32;
    this.send.connect(this.convolver).connect(this.wet).connect(destination);

    this.voiceNoise = createNoiseBuffer(context, 1, "white", "voice-noise");
    this.rumbleNoise = createNoiseBuffer(context, 12, "brown", "tram-rumble");
    const origin = options.origin ?? { x: 0, y: 0, z: 0 };
    const anchor = (offset: Vec3): Vec3 => ({
      x: origin.x + offset.x,
      y: origin.y + offset.y,
      z: origin.z + offset.z,
    });
    const anchors: Record<AmbienceLayerId, Vec3> = {
      river: options.anchors?.river ?? anchor({ x: -30, y: 0, z: 170 }),
      street: options.anchors?.street ?? anchor({ x: 38, y: 1, z: -24 }),
      traffic: options.anchors?.traffic ?? anchor({ x: -110, y: 2, z: -80 }),
      crowd: options.anchors?.crowd ?? anchor({ x: 60, y: 1, z: -46 }),
      gulls: options.anchors?.gulls ?? anchor({ x: -40, y: 35, z: 90 }),
      rain: options.anchors?.rain ?? anchor({ x: 0, y: 0, z: 0 }),
      wind: options.anchors?.wind ?? anchor({ x: 0, y: 0, z: 0 }),
      fado: options.anchors?.fado ?? anchor({ x: 82, y: 2, z: -38 }),
    };

    this.addNoiseLayer("river", origin, anchors.river, "brown", "lowpass", 420, 0.6, "river");
    this.addNoiseLayer("street", origin, anchors.street, "pink", "bandpass", 760, 0.7, "street");
    this.addNoiseLayer("traffic", origin, anchors.traffic, "brown", "lowpass", 260, 0.5, "traffic");
    this.addNoiseLayer("crowd", origin, anchors.crowd, "pink", "bandpass", 640, 1.1, "crowd");
    this.addNoiseLayer("rain", origin, anchors.rain, "white", "highpass", 1400, 0.4, "rain");
    this.addNoiseLayer("wind", origin, anchors.wind, "white", "bandpass", 1100, 0.5, "wind");
    this.offsets.set("gulls", {
      x: anchors.gulls.x - origin.x,
      y: anchors.gulls.y - origin.y,
      z: anchors.gulls.z - origin.z,
    });
    this.offsets.set("fado", {
      x: anchors.fado.x - origin.x,
      y: anchors.fado.y - origin.y,
      z: anchors.fado.z - origin.z,
    });

    this.addSwell("river", 0.055, 0.12);
    this.addSwell("traffic", 0.031, 0.08);
  }

  private addNoiseLayer(
    id: AmbienceLayerId,
    origin: Vec3,
    position: Vec3,
    color: "white" | "pink" | "brown",
    filterType: BiquadFilterType,
    frequency: number,
    q: number,
    seed: string,
  ): void {
    const source = noiseSource(
      this.context,
      createNoiseBuffer(this.context, 3, color, `layer-${seed}`),
      0,
    );
    const filter = this.context.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    const panner = createPanner(this.context, position);
    source.connect(filter).connect(gain).connect(panner).connect(this.bus);
    panner.connect(this.send);
    const offset = {
      x: position.x - origin.x,
      y: position.y - origin.y,
      z: position.z - origin.z,
    };
    this.layers.set(id, { gain, panner, offset });
    this.offsets.set(id, offset);
    this.sources.push(source);
  }

  private addSwell(id: AmbienceLayerId, rate: number, depth: number): void {
    const voice = this.layers.get(id);
    if (!voice) return;
    const lfo = this.context.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = rate;
    const amount = this.context.createGain();
    amount.gain.value = depth;
    lfo.connect(amount).connect(voice.gain.gain);
    lfo.start(0);
    this.oscillators.push(lfo);
  }

  /** Update layer gains and schedule any one-shot cues that fall in the window. */
  update(now: number, context: AmbienceContext, horizon = 1): void {
    if (this.disposed) return;
    const mixes = ambienceLayerMixes(context);
    const listener = context.listener;
    for (const mix of mixes) {
      const voice = this.layers.get(mix.id);
      if (!voice) continue;
      // The bed is a local soundscape: its anchors follow the listener instead
      // of sitting at the world origin where distance roll-off silenced them.
      setPannerPosition(
        voice.panner,
        {
          x: listener.x + voice.offset.x,
          y: listener.y + voice.offset.y,
          z: listener.z + voice.offset.z,
        },
        now,
        0.4,
      );
      voice.gain.gain.setTargetAtTime(clamp01(mix.gain * LAYER_TRIM[mix.id]), now, 0.35);
    }
    const heading = context.heading ?? 0;
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);
    const panForLayer = (id: AmbienceLayerId, variation: number): number => {
      const offset = this.offsets.get(id);
      if (!offset) return clamp(variation * 0.3, -1, 1);
      const length = Math.hypot(offset.x, offset.z);
      if (length < 0.01) return 0;
      const base = (offset.x * rightX + offset.z * rightZ) / length;
      return clamp(base * 0.9 + variation * 0.12, -1, 1);
    };
    for (const original of this.planner.cues(now, horizon, context)) {
      let cue = original;
      if (cue.kind === "gull") {
        cue = { ...cue, pan: panForLayer("gulls", cue.pan) };
      } else if (cue.kind === "fado-note") {
        cue = { ...cue, pan: panForLayer("fado", cue.pan - 0.3) };
      }
      this.scheduleCue(cue, now);
    }
  }

  private scheduleCue(cue: AmbienceCue, now: number): void {
    const at = Math.max(cue.at, now + 0.01);
    switch (cue.kind) {
      case "gull":
        this.gull(cue, at);
        break;
      case "tram-pass":
        this.tram(cue, at);
        break;
      case "horn":
        this.horn(cue, at);
        break;
      case "crowd-voice":
        this.crowd(cue, at);
        break;
      case "fado-note":
        this.fado(cue, at);
        break;
    }
  }

  private gull(cue: AmbienceCue, at: number): void {
    const out = createCueOutput(this.context, this.bus, cue);
    const oscillator = this.context.createOscillator();
    oscillator.type = "triangle";
    const base = 1250 + cue.pan * 90;
    oscillator.frequency.setValueAtTime(base, at);
    oscillator.frequency.exponentialRampToValueAtTime(base * 1.9, at + cue.duration * 0.35);
    oscillator.frequency.exponentialRampToValueAtTime(base * 0.72, at + cue.duration);
    const envelope = this.context.createGain();
    applyEnvelope(envelope.gain, at, 0.9, 0.02, cue.duration);
    oscillator.connect(envelope).connect(out.input);
    oscillator.start(at);
    oscillator.stop(at + cue.duration + 0.08);

    const rasp = this.context.createBufferSource();
    rasp.buffer = this.voiceNoise;
    const raspFilter = this.context.createBiquadFilter();
    raspFilter.type = "bandpass";
    raspFilter.frequency.value = 2600;
    raspFilter.Q.value = 3;
    const raspGain = this.context.createGain();
    applyEnvelope(raspGain.gain, at, 0.18, 0.01, cue.duration * 0.8);
    rasp.connect(raspFilter).connect(raspGain).connect(out.input);
    rasp.start(at, 0, cue.duration + 0.1);
  }

  private tram(cue: AmbienceCue, at: number): void {
    const out = createCueOutput(this.context, this.bus, cue);
    const distanceGain = clamp(1 / (1 + cue.distance / 55), 0.12, 1);
    out.output.pan.setValueAtTime(cue.pan - 0.45, at);
    out.output.pan.linearRampToValueAtTime(cue.pan + 0.45, at + cue.duration);
    out.gain.gain.setValueAtTime(0.0001, at);
    out.gain.gain.linearRampToValueAtTime(cue.gain * distanceGain * 0.55, at + cue.duration * 0.3);
    out.gain.gain.linearRampToValueAtTime(cue.gain * distanceGain * 0.47, at + cue.duration * 0.7);
    out.gain.gain.linearRampToValueAtTime(0.0001, at + cue.duration);

    const rumble = this.context.createBufferSource();
    rumble.buffer = this.rumbleNoise;
    rumble.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 280;
    const gain = this.context.createGain();
    gain.gain.value = 0.6;
    rumble.connect(filter).connect(gain).connect(out.input);
    rumble.start(at);
    rumble.stop(at + cue.duration);

    const metal = this.context.createOscillator();
    metal.type = "sawtooth";
    metal.frequency.value = 96;
    const metalFilter = this.context.createBiquadFilter();
    metalFilter.type = "lowpass";
    metalFilter.frequency.value = 320;
    const metalGain = this.context.createGain();
    metalGain.gain.value = 0.09;
    metal.connect(metalFilter).connect(metalGain).connect(out.input);
    metal.start(at);
    metal.stop(at + cue.duration);

    for (const bellAt of [at + 1.4, at + cue.duration * 0.55]) {
      for (const frequency of [1046, 1568]) {
        const bell = this.context.createOscillator();
        bell.type = "sine";
        bell.frequency.value = frequency;
        const bellGain = this.context.createGain();
        applyEnvelope(bellGain.gain, bellAt, 0.18, 0.005, 1.1);
        bell.connect(bellGain).connect(out.input);
        bell.start(bellAt);
        bell.stop(bellAt + 1.3);
      }
    }
    out.output.connect(this.send);
  }

  /** Double tram-bell strike ("tlim-tlim"), e.g. a 28E held up on its track. */
  bell(now: number, pan = 0, gain = 0.6): void {
    if (this.disposed) return;
    const panner = this.context.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const level = this.context.createGain();
    level.gain.value = gain;
    level.connect(panner).connect(this.bus);
    for (const strike of [now, now + 0.28]) {
      for (const frequency of [1046, 1568, 2093]) {
        const bell = this.context.createOscillator();
        bell.type = "sine";
        bell.frequency.value = frequency;
        const bellGain = this.context.createGain();
        applyEnvelope(bellGain.gain, strike, frequency > 2000 ? 0.04 : 0.11, 0.004, 0.9);
        bell.connect(bellGain).connect(level);
        bell.start(strike);
        bell.stop(strike + 1);
      }
    }
  }

  /**
   * A collision: a low thump from filtered noise plus a short metallic
   * clank, both scaled by `strength` (0–1).
   */
  crash(now: number, strength: number, pan = 0, gain = 0.8): void {
    if (this.disposed) return;
    const s = Math.max(0, Math.min(1, strength));
    const panner = this.context.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const level = this.context.createGain();
    level.gain.value = gain * (0.35 + 0.65 * s) * 0.45;
    level.connect(panner).connect(this.bus);
    const thump = this.context.createBufferSource();
    thump.buffer = this.rumbleNoise;
    const low = this.context.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 180 + 500 * s;
    const thumpGain = this.context.createGain();
    applyEnvelope(thumpGain.gain, now, 1, 0.003, 0.25 + 0.35 * s);
    thump.connect(low).connect(thumpGain).connect(level);
    thump.start(now);
    thump.stop(now + 0.8);
    const crunch = this.context.createBufferSource();
    crunch.buffer = this.voiceNoise;
    const band = this.context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1800;
    band.Q.value = 0.8;
    const crunchGain = this.context.createGain();
    applyEnvelope(crunchGain.gain, now, 0.5 * s, 0.002, 0.18 + 0.2 * s);
    crunch.connect(band).connect(crunchGain).connect(level);
    crunch.start(now);
    crunch.stop(now + 0.6);
    for (const frequency of [437, 611]) {
      const clank = this.context.createOscillator();
      clank.type = "square";
      clank.frequency.value = frequency;
      const clankGain = this.context.createGain();
      applyEnvelope(clankGain.gain, now + 0.01, 0.05 * s, 0.002, 0.22);
      clank.connect(clankGain).connect(level);
      clank.start(now);
      clank.stop(now + 0.4);
    }
  }

  /** One-shot horn for the player vehicle (car variant of the ambience horn). */
  honk(now: number, pan = 0, gain = 0.5): void {
    if (this.disposed) return;
    this.horn(
      {
        kind: "horn",
        at: now,
        duration: 0.45,
        gain,
        pan,
        distance: 9,
        variant: "car",
      },
      now,
    );
  }

  private horn(cue: AmbienceCue, at: number): void {
    const out = createCueOutput(this.context, this.bus, cue);
    if (cue.variant === "ferry") {
      const filter = this.context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 520;
      filter.connect(out.input);
      for (const frequency of [92, 110, 138]) {
        const oscillator = this.context.createOscillator();
        oscillator.type = "sawtooth";
        oscillator.frequency.value = frequency;
        const gain = this.context.createGain();
        applyEnvelope(gain.gain, at, 0.55, 0.5, 1.6);
        oscillator.connect(gain).connect(filter);
        oscillator.start(at);
        oscillator.stop(at + 2.2);
      }
    } else {
      for (const frequency of [392, 494]) {
        const oscillator = this.context.createOscillator();
        oscillator.type = "square";
        oscillator.frequency.value = frequency;
        const filter = this.context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 1400;
        const gain = this.context.createGain();
        applyEnvelope(gain.gain, at, 0.4, 0.01, 0.3);
        oscillator.connect(filter).connect(gain).connect(out.input);
        oscillator.start(at);
        oscillator.stop(at + 0.45);
      }
    }
    out.output.connect(this.send);
  }

  private crowd(cue: AmbienceCue, at: number): void {
    const out = createCueOutput(this.context, this.bus, cue);
    const source = this.context.createBufferSource();
    source.buffer = this.voiceNoise;
    const formantA = this.context.createBiquadFilter();
    formantA.type = "bandpass";
    formantA.frequency.value = 520 + (cue.pan + 1) * 90;
    formantA.Q.value = 1.6;
    const formantB = this.context.createBiquadFilter();
    formantB.type = "bandpass";
    formantB.frequency.value = 1180 + (1 - cue.pan) * 180;
    formantB.Q.value = 2.2;
    const envelope = this.context.createGain();
    applyEnvelope(envelope.gain, at, 1.5, 0.04, cue.duration);
    source.connect(formantA).connect(envelope);
    source.connect(formantB).connect(envelope);
    envelope.connect(out.input);
    source.start(at, 0.05, cue.duration + 0.1);
  }

  private fado(cue: AmbienceCue, at: number): void {
    const midi = cue.midi ?? 62;
    const frequency = midiToFrequency(midi);
    const out = createCueOutput(this.context, this.bus, cue);
    if (cue.variant === "guitar") {
      const duration = Math.min(cue.duration, 1.1);
      const filter = this.context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = Math.min(5200, frequency * 7);
      filter.Q.value = 1.2;
      const gain = this.context.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.85, at + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      gain.gain.setValueAtTime(0, at + duration + 0.02);
      filter.connect(gain).connect(out.input);
      for (const [type, ratio, level] of [
        ["triangle", 1, 1],
        ["sawtooth", 2.004, 0.25],
      ] as const) {
        const oscillator = this.context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.value = frequency * ratio;
        const levelGain = this.context.createGain();
        levelGain.gain.value = level;
        oscillator.connect(levelGain).connect(filter);
        oscillator.start(at);
        oscillator.stop(at + duration + 0.08);
      }
      out.output.connect(this.send);
      return;
    }
    const isBass = cue.variant === "bass";
    const duration = isBass ? cue.duration : Math.min(cue.duration, 1.2);
    const oscillator = this.context.createOscillator();
    oscillator.type = isBass ? "sine" : "triangle";
    oscillator.frequency.value = frequency;
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = isBass ? 500 : 1900;
    filter.Q.value = 1.4;
    const gain = this.context.createGain();
    applyEnvelope(gain.gain, at, isBass ? 0.85 : 0.85, 0.006, duration);
    oscillator.connect(filter).connect(gain).connect(out.input);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.1);

    if (!isBass) {
      const overtone = this.context.createOscillator();
      overtone.type = "sawtooth";
      overtone.frequency.value = frequency * 2.005;
      const overtoneGain = this.context.createGain();
      applyEnvelope(overtoneGain.gain, at, 0.14, 0.004, duration * 0.6);
      overtone.connect(overtoneGain).connect(out.input);
      overtone.start(at);
      overtone.stop(at + duration);
    }
    out.output.connect(this.send);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    for (const oscillator of this.oscillators) {
      try {
        oscillator.stop();
      } catch {
        // Already stopped.
      }
    }
    this.sources.length = 0;
    this.oscillators.length = 0;
    this.layers.clear();
    this.bus.disconnect();
    this.send.disconnect();
    this.convolver.disconnect();
    this.wet.disconnect();
  }
}
