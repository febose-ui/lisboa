import type { Vec3 } from "../contracts";
import { clamp, clamp01, createRandom } from "./random";
import { applyEnvelope, createNoiseBuffer, createPanner, setPannerPosition } from "./synth";

export interface MovingSound {
  readonly position: Vec3;
  readonly speedMps: number;
}

export type FootSurface = "calcada" | "asphalt" | "soft";

export interface StreetAudioFrame {
  readonly tyreSlip?: number;
  /** Fraction of all tyres currently bearing on stone paving. */
  readonly stoneContact?: number;
  readonly shore?: Vec3 | null;
  readonly crowdDensity?: number;
  readonly buskerDistance?: number;
  readonly siren?: MovingSound;
  readonly tram?: MovingSound;
  readonly walk?: {
    readonly speedMps: number;
    readonly grounded: boolean;
    readonly surface: FootSurface;
  };
}

const ZERO = { x: 0, y: 0, z: 0 };
const FOOT_FILTER = { calcada: 2200, asphalt: 1350, soft: 680 };
type SpatialVoice = { readonly level: GainNode; readonly panner: PannerNode };

function spatialVoice(context: AudioContext, output: AudioNode, reach: number): SpatialVoice {
  const level = context.createGain();
  level.gain.value = 0;
  const panner = createPanner(context, ZERO);
  panner.refDistance = reach;
  level.connect(panner).connect(output);
  return { level, panner };
}

/** Audibly follows the actual collision, actor and transit simulation. */
export class StreetAudio {
  private readonly timeSignal: OscillatorNode;
  private readonly sirenTone: OscillatorNode;
  private readonly tramTone: OscillatorNode;
  private readonly sirenVoice: SpatialVoice;
  private readonly tramVoice: SpatialVoice;
  private readonly footNoise: AudioBuffer;
  private readonly impactNoise: AudioBuffer;
  private readonly random = createRandom("lisboa-calçada");
  private stepTimer = 0;
  private leftFoot = false;

  constructor(
    private readonly context: AudioContext,
    private readonly output: AudioNode,
  ) {
    this.sirenVoice = spatialVoice(context, output, 17);
    this.tramVoice = spatialVoice(context, output, 13);
    this.footNoise = createNoiseBuffer(context, 0.33, "white", "step-on-setts");
    this.impactNoise = createNoiseBuffer(context, 0.42, "brown", "bent-bodywork");

    this.sirenTone = context.createOscillator();
    this.sirenTone.type = "triangle";
    this.sirenTone.frequency.value = 710;
    this.timeSignal = context.createOscillator();
    this.timeSignal.type = "sine";
    this.timeSignal.frequency.value = 1.8;
    const sweep = context.createGain();
    sweep.gain.value = 245;
    this.timeSignal.connect(sweep).connect(this.sirenTone.frequency);
    this.sirenTone.connect(this.sirenVoice.level);

    this.tramTone = context.createOscillator();
    this.tramTone.type = "sawtooth";
    const railFilter = context.createBiquadFilter();
    railFilter.type = "lowpass";
    railFilter.frequency.value = 260;
    this.tramTone.connect(railFilter).connect(this.tramVoice.level);
    for (const oscillator of [this.sirenTone, this.timeSignal, this.tramTone])
      oscillator.start(context.currentTime);
  }

  update(delta: number, now: number, frame: StreetAudioFrame) {
    const { siren, tram, walk } = frame;
    if (siren) {
      setPannerPosition(this.sirenVoice.panner, siren.position, now);
      this.timeSignal.frequency.setTargetAtTime(1.7 + Math.abs(siren.speedMps) * 0.015, now, 0.15);
    }
    this.sirenVoice.level.gain.setTargetAtTime(siren ? 0.23 : 0, now, 0.13);
    if (tram) {
      setPannerPosition(this.tramVoice.panner, tram.position, now);
      this.tramTone.frequency.setTargetAtTime(32 + Math.abs(tram.speedMps) * 10, now, 0.15);
    }
    this.tramVoice.level.gain.setTargetAtTime(
      tram ? 0.12 * clamp01(Math.abs(tram.speedMps) / 5) : 0,
      now,
      0.18,
    );
    if (!walk?.grounded || walk.speedMps < 0.7) {
      this.stepTimer = 0;
      return;
    }
    this.stepTimer -= delta;
    if (this.stepTimer > 0) return;
    this.stepTimer += clamp(0.65 - walk.speedMps * 0.052, 0.23, 0.58);
    this.footstep(now + 0.012, walk.speedMps, walk.surface);
  }

  private footstep(at: number, pace: number, surface: FootSurface) {
    const { context } = this;
    const source = context.createBufferSource();
    source.buffer = this.footNoise;
    source.playbackRate.value = this.random.between(0.82, 1.19);
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = FOOT_FILTER[surface] * this.random.between(0.85, 1.13);
    filter.Q.value = surface === "calcada" ? 1.25 : 0.66;
    const envelope = context.createGain();
    const pan = context.createStereoPanner();
    pan.pan.value = this.leftFoot ? -0.13 : 0.13;
    this.leftFoot = !this.leftFoot;
    applyEnvelope(envelope.gain, at, clamp(0.11 + pace * 0.026, 0.08, 0.28), 0.009, 0.16);
    source.connect(filter).connect(envelope).connect(pan).connect(this.output);
    source.addEventListener("ended", () => pan.disconnect(), { once: true });
    source.start(at);
    source.stop(at + 0.22);
  }

  impact(position: Vec3, severity: number): void {
    const { context } = this;
    const at = context.currentTime + 0.006;
    const source = context.createBufferSource();
    source.buffer = this.impactNoise;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(900 + severity * 1650, at);
    filter.frequency.exponentialRampToValueAtTime(100, at + 0.27);
    const envelope = context.createGain();
    applyEnvelope(envelope.gain, at, Math.min(0.65, 0.07 + severity * 0.85), 0.008, 0.31);
    const panner = createPanner(context, position);
    panner.refDistance = 11;
    source.connect(filter).connect(envelope).connect(panner).connect(this.output);
    source.addEventListener("ended", () => panner.disconnect(), { once: true });
    source.start(at);
  }

  dispose() {
    for (const oscillator of [this.sirenTone, this.timeSignal, this.tramTone]) oscillator.stop();
    this.sirenVoice.panner.disconnect();
    this.tramVoice.panner.disconnect();
  }
}
