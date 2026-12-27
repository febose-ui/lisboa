import type { EngineTelemetry } from "./engine-model";
import type { Vec3 } from "../contracts";
import { clamp, clamp01 } from "./random";
import { createNoiseBuffer, createPanner, setPannerPosition } from "./synth";

export interface EngineAudioOptions {
  readonly seed?: string | number;
}

/**
 * Layered engine voice: two detuned saws, a sub, an intake hiss, exhaust noise,
 * tyre roar and wind. RPM/load/cutoff follow `EngineTelemetry`, so gear changes
 * and throttle are audible rather than a single static loop.
 */
export class EngineAudio {
  private readonly context: AudioContext;
  private readonly panner: PannerNode;
  private readonly master: GainNode;
  /** Engine tones, which follow load. Road and wind noise follow speed instead. */
  private readonly body: GainNode;
  private readonly road: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly sawA: OscillatorNode;
  private readonly sawB: OscillatorNode;
  private readonly sub: OscillatorNode;
  private readonly whine: OscillatorNode;
  private readonly intake: AudioBufferSourceNode;
  private readonly intakeGain: GainNode;
  private readonly exhaust: AudioBufferSourceNode;
  private readonly exhaustFilter: BiquadFilterNode;
  private readonly exhaustGain: GainNode;
  private readonly tyre: AudioBufferSourceNode;
  private readonly tyreGain: GainNode;
  private readonly tyreFilter: BiquadFilterNode;
  private readonly stoneFilter: BiquadFilterNode;
  private readonly stoneGain: GainNode;
  private readonly wind: AudioBufferSourceNode;
  private readonly windGain: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private active = false;
  private shiftUntil = 0;
  private disposed = false;

  constructor(context: AudioContext, destination: AudioNode, options: EngineAudioOptions = {}) {
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.panner = createPanner(context, { x: 0, y: 0, z: 0 });
    this.master.connect(this.panner).connect(destination);
    this.body = context.createGain();
    this.body.gain.value = 0;
    this.body.connect(this.master);
    this.road = context.createGain();
    this.road.gain.value = 0.46;
    this.road.connect(this.master);

    const shaper = context.createWaveShaper();
    const curve = new Float32Array(256);
    for (let index = 0; index < curve.length; index += 1) {
      const x = (index / (curve.length - 1)) * 2 - 1;
      curve[index] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;

    this.tone = context.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.frequency.value = 420;
    this.tone.Q.value = 1.1;
    shaper.connect(this.tone).connect(this.body);

    this.sawA = context.createOscillator();
    this.sawA.type = "sawtooth";
    this.sawA.frequency.value = 70;
    const sawAGain = context.createGain();
    sawAGain.gain.value = 0.24;
    this.sawA.connect(sawAGain).connect(shaper);

    this.sawB = context.createOscillator();
    this.sawB.type = "sawtooth";
    this.sawB.frequency.value = 70;
    this.sawB.detune.value = 11;
    const sawBGain = context.createGain();
    sawBGain.gain.value = 0.16;
    this.sawB.connect(sawBGain).connect(shaper);

    this.sub = context.createOscillator();
    this.sub.type = "square";
    this.sub.frequency.value = 35;
    const subGain = context.createGain();
    subGain.gain.value = 0.18;
    this.sub.connect(subGain).connect(shaper);

    this.whine = context.createOscillator();
    this.whine.type = "sine";
    this.whine.frequency.value = 600;
    const whineGain = context.createGain();
    whineGain.gain.value = 0.015;
    this.whine.connect(whineGain).connect(this.body);

    this.intake = context.createBufferSource();
    this.intake.buffer = createNoiseBuffer(
      context,
      2,
      "pink",
      `${options.seed ?? "engine"}-intake`,
    );
    this.intake.loop = true;
    const intakeFilter = context.createBiquadFilter();
    intakeFilter.type = "bandpass";
    intakeFilter.frequency.value = 900;
    intakeFilter.Q.value = 0.7;
    this.intakeGain = context.createGain();
    this.intakeGain.gain.value = 0;
    this.intake.connect(intakeFilter).connect(this.intakeGain).connect(this.body);

    this.exhaust = context.createBufferSource();
    this.exhaust.buffer = createNoiseBuffer(
      context,
      2,
      "brown",
      `${options.seed ?? "engine"}-exhaust`,
    );
    this.exhaust.loop = true;
    this.exhaustFilter = context.createBiquadFilter();
    this.exhaustFilter.type = "bandpass";
    this.exhaustFilter.frequency.value = 110;
    this.exhaustFilter.Q.value = 1.5;
    this.exhaustGain = context.createGain();
    this.exhaustGain.gain.value = 0;
    this.exhaust.connect(this.exhaustFilter).connect(this.exhaustGain).connect(this.body);

    this.tyre = context.createBufferSource();
    this.tyre.buffer = createNoiseBuffer(context, 2, "pink", `${options.seed ?? "engine"}-tyre`);
    this.tyre.loop = true;
    // Feed the existing tyre noise through a separate chassis resonance.
    // Keeping it below the skid band leaves braking and radio cues distinct.
    this.stoneFilter = context.createBiquadFilter();
    this.stoneFilter.type = "bandpass";
    this.stoneFilter.Q.value = 1.6;
    this.stoneFilter.frequency.value = 100;
    this.stoneGain = context.createGain();
    this.stoneGain.gain.value = 0;
    this.tyre.connect(this.stoneFilter).connect(this.stoneGain).connect(this.road);
    this.tyreFilter = context.createBiquadFilter();
    this.tyreFilter.type = "bandpass";
    this.tyreFilter.frequency.value = 1500;
    this.tyreFilter.Q.value = 0.5;
    this.tyreGain = context.createGain();
    this.tyreGain.gain.value = 0;
    this.tyre.connect(this.tyreFilter).connect(this.tyreGain).connect(this.road);

    this.wind = context.createBufferSource();
    this.wind.buffer = createNoiseBuffer(context, 2, "white", `${options.seed ?? "engine"}-wind`);
    this.wind.loop = true;
    const windFilter = context.createBiquadFilter();
    windFilter.type = "highpass";
    windFilter.frequency.value = 700;
    this.windGain = context.createGain();
    this.windGain.gain.value = 0;
    this.wind.connect(windFilter).connect(this.windGain).connect(this.road);

    this.sources.push(
      this.sawA,
      this.sawB,
      this.sub,
      this.whine,
      this.intake,
      this.exhaust,
      this.tyre,
      this.wind,
    );
    const now = context.currentTime;
    for (const source of this.sources) source.start(now);
  }

  /** Fade the engine in when the player is driving, out when they leave. */
  setActive(active: boolean): void {
    this.active = active;
  }

  setPosition(position: Vec3): void {
    setPannerPosition(this.panner, position, this.context.currentTime, 0.04);
  }

  update(now: number, telemetry: EngineTelemetry, tyreSlip = 0, stoneContact = 0): void {
    if (this.disposed) return;
    const rpm = clamp(telemetry.rpm, 500, 7200);
    const firing = (rpm / 60) * 2;
    const load = clamp01(telemetry.load);
    const speed = Math.abs(telemetry.speedMps);
    const speedRatio = clamp01(speed / 42);

    this.sawA.frequency.setTargetAtTime(firing * 2, now, 0.035);
    this.sawB.frequency.setTargetAtTime(firing * 1.99, now, 0.035);
    this.sub.frequency.setTargetAtTime(firing, now, 0.035);
    this.whine.frequency.setTargetAtTime(firing * 7.2, now, 0.05);
    this.tone.frequency.setTargetAtTime(
      clamp(300 + load * 2200 + (rpm / 7200) * 900, 260, 3600),
      now,
      0.05,
    );
    this.exhaustFilter.frequency.setTargetAtTime(90 + firing * 0.7, now, 0.05);

    if (telemetry.shifting) {
      this.shiftUntil = now + 0.18;
      this.exhaustPop(now);
    }
    const shiftDip = now < this.shiftUntil ? 0.58 : 1;
    this.master.gain.setTargetAtTime(this.active ? 1 : 0, now, this.active ? 0.08 : 0.3);
    this.body.gain.setTargetAtTime((0.12 + load * 0.3) * shiftDip, now, 0.08);
    this.intakeGain.gain.setTargetAtTime(this.active ? 0.035 + load * 0.12 : 0, now, 0.08);
    this.exhaustGain.gain.setTargetAtTime(this.active ? 0.05 + load * 0.12 : 0, now, 0.08);
    const slip = clamp01(tyreSlip);
    const stone = clamp01(stoneContact) * clamp01((speed - 0.3) / 8);
    this.stoneFilter.frequency.setTargetAtTime(90 + Math.min(speed, 30) * 9, now, 0.06);
    this.stoneGain.gain.setTargetAtTime(
      this.active ? stone * 0.58 * (1 - slip * 0.7) : 0,
      now,
      0.055,
    );
    this.tyreFilter.frequency.setTargetAtTime(1500 + slip * 1600, now, 0.09);
    this.tyreFilter.Q.setTargetAtTime(0.5 + slip * 4.5, now, 0.09);
    this.tyreGain.gain.setTargetAtTime(
      this.active ? speedRatio * 0.16 + slip * 0.45 : 0,
      now,
      0.08,
    );
    this.windGain.gain.setTargetAtTime(this.active ? speedRatio * speedRatio * 0.12 : 0, now, 0.12);
  }

  private exhaustPop(now: number): void {
    if (!this.active) return;
    const source = this.context.createBufferSource();
    source.buffer = this.exhaust.buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 220;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    source.connect(filter).connect(gain).connect(this.body);
    source.start(now, 0.2, 0.16);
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
    this.sources.length = 0;
    this.body.disconnect();
    this.road.disconnect();
    this.master.disconnect();
    this.panner.disconnect();
  }
}
