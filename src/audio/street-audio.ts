import type { Vec3 } from "../contracts";
import {
  FootstepPlanner,
  playFootstep,
  RideHum,
  type FootstepSurface,
  type RideHumKind,
} from "./cues";
import { clamp, clamp01 } from "./random";
import { Siren } from "./siren";
import { applyEnvelope, createNoiseBuffer, createPanner, setPannerPosition } from "./synth";

export interface MovingSound {
  readonly position: Vec3;
  readonly speedMps: number;
}

/** `soft` is grass or bare earth; `interior` is for rooms the player walks through. */
export type FootSurface = "calcada" | "asphalt" | "soft" | "interior";

export interface StreetAudioFrame {
  readonly tyreSlip?: number;
  /** Fraction of all tyres currently bearing on stone paving. */
  readonly stoneContact?: number;
  readonly shore?: Vec3 | null;
  readonly crowdDensity?: number;
  readonly buskerDistance?: number;
  /** District id under the listener. */
  readonly district?: string;
  readonly siren?: MovingSound;
  readonly tram?: MovingSound;
  readonly walk?: {
    readonly speedMps: number;
    readonly grounded: boolean;
    readonly surface: FootSurface;
    /** The animated legs. Steps land with the visible heel when this is given. */
    readonly gait?: { readonly phase: number; readonly clip: string };
  };
  /** The vehicle the player is a passenger in. */
  readonly ride?: { readonly kind: RideHumKind; readonly speedMps: number };
}

const ZERO = { x: 0, y: 0, z: 0 };
const MATERIAL: Readonly<Record<FootSurface, FootstepSurface>> = {
  calcada: "calcada",
  asphalt: "asphalt",
  soft: "grass",
  interior: "interior",
};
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
  private siren?: Siren;
  private sirenHeardAt = 0;
  private readonly steps = new FootstepPlanner();
  private hum?: RideHum;
  private humKind?: RideHumKind;
  private humLevel = 0;
  private readonly tramTone: OscillatorNode;
  private readonly sirenVoice: SpatialVoice;
  private readonly tramVoice: SpatialVoice;
  private readonly impactNoise: AudioBuffer;
  private stepTimer = 0;
  private stepCount = 0;

  constructor(
    private readonly context: AudioContext,
    private readonly output: AudioNode,
  ) {
    this.sirenVoice = spatialVoice(context, output, 17);
    this.tramVoice = spatialVoice(context, output, 13);
    this.impactNoise = createNoiseBuffer(context, 0.42, "brown", "bent-bodywork");

    this.tramTone = context.createOscillator();
    this.tramTone.type = "sawtooth";
    const railFilter = context.createBiquadFilter();
    railFilter.type = "lowpass";
    railFilter.frequency.value = 260;
    this.tramTone.connect(railFilter).connect(this.tramVoice.level);
    this.sirenVoice.level.gain.value = 1;
    this.tramTone.start(context.currentTime);
  }

  update(delta: number, now: number, frame: StreetAudioFrame) {
    const { siren, tram, walk, ride } = frame;
    if (siren) {
      setPannerPosition(this.sirenVoice.panner, siren.position, now);
      this.siren ??= new Siren(this.context, this.sirenVoice.level);
      this.sirenHeardAt = now;
      this.siren.set(1, now);
    } else if (this.siren) {
      this.siren.set(0, now);
      if (now - this.sirenHeardAt > 1) {
        this.siren.release(now);
        this.siren = undefined;
      }
    }
    if (ride) this.hum ??= new RideHum(this.context, this.output);
    // Rolling stock idles at a stop and gets louder on the move.
    const humLevel = ride ? 0.4 + Math.min(0.6, Math.abs(ride.speedMps) / 12) : 0;
    if (ride?.kind !== this.humKind || Math.abs(humLevel - this.humLevel) > 0.04) {
      this.humKind = ride?.kind;
      this.humLevel = humLevel;
      this.hum?.set(ride?.kind ?? null, humLevel, now);
    }
    if (tram) {
      setPannerPosition(this.tramVoice.panner, tram.position, now);
      this.tramTone.frequency.setTargetAtTime(32 + Math.abs(tram.speedMps) * 10, now, 0.15);
    }
    this.tramVoice.level.gain.setTargetAtTime(
      // Aboard, the hum above carries the car the player is sitting in.
      tram ? (ride?.kind === "tram" ? 0.05 : 0.12) * clamp01(Math.abs(tram.speedMps) / 5) : 0,
      now,
      0.18,
    );
    if (!walk?.grounded || walk.speedMps < 0.7) {
      this.stepTimer = 0;
      this.steps.reset();
      return;
    }
    if (walk.gait) {
      for (const step of this.steps.sample({
        ...walk.gait,
        grounded: true,
        speed: walk.speedMps,
        surface: MATERIAL[walk.surface],
      }))
        this.footstep(now + 0.004, step.surface, step.gain, step.run);
      return;
    }
    this.stepTimer -= delta;
    if (this.stepTimer > 0) return;
    this.stepTimer += clamp(0.65 - walk.speedMps * 0.052, 0.23, 0.58);
    this.footstep(now + 0.012, MATERIAL[walk.surface], 0.9, walk.speedMps > 3.4);
  }

  private footstep(at: number, surface: FootstepSurface, gain: number, run: boolean) {
    this.stepCount++;
    playFootstep(this.context, this.output, surface, {
      at,
      gain: gain * 0.9,
      run,
      pan: this.stepCount % 2 ? 0.13 : -0.13,
      seed: `step-${this.stepCount}`,
    });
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
    applyEnvelope(envelope.gain, at, Math.min(3.4, 0.5 + severity * 3.2), 0.008, 0.31);
    const panner = createPanner(context, position);
    panner.refDistance = 11;
    source.connect(filter).connect(envelope).connect(panner).connect(this.output);
    source.addEventListener("ended", () => panner.disconnect(), { once: true });
    source.start(at);
  }

  dispose() {
    this.tramTone.stop();
    this.siren?.dispose();
    this.hum?.dispose();
    this.sirenVoice.panner.disconnect();
    this.tramVoice.panner.disconnect();
  }
}
