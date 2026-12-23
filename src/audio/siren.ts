import type { Vec3 } from "../contracts";

/** An original two-tone horn, the pattern Lisbon's patrol cars use. */
export class Siren {
  private readonly out: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly depth: GainNode;
  private readonly oscillators: OscillatorNode[] = [];

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
  ) {
    this.out = context.createGain();
    this.out.gain.value = 0;
    this.filter = context.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 1500;
    const tone = context.createOscillator();
    tone.type = "square";
    tone.frequency.value = 510;
    // A slow square wave swaps between the two notes.
    const swap = context.createOscillator();
    swap.type = "square";
    swap.frequency.value = 0.9;
    this.depth = context.createGain();
    this.depth.gain.value = 75;
    swap.connect(this.depth).connect(tone.frequency);
    tone.connect(this.filter).connect(this.out).connect(destination);
    for (const oscillator of [tone, swap]) {
      oscillator.start();
      this.oscillators.push(oscillator);
    }
  }

  /** Loudness from 0 to 1. */
  set(level: number): void {
    const loudness = Math.max(0, Math.min(1, level));
    this.out.gain.setTargetAtTime(loudness * 0.12, this.context.currentTime, 0.12);
  }

  dispose(): void {
    for (const oscillator of this.oscillators) oscillator.stop();
    for (const oscillator of this.oscillators) oscillator.disconnect();
    this.depth.disconnect();
    this.filter.disconnect();
    this.out.disconnect();
  }
}

/**
 * Siren loudness for the nearest active pursuit unit: zero with no wanted
 * level or no units, rising to 1 when a patrol car is on top of the listener.
 */
export function pursuitSirenLevel(
  listener: Vec3,
  wantedLevel: number,
  units: readonly { readonly position: Vec3 }[],
): number {
  if (!(wantedLevel > 0) || units.length === 0) return 0;
  let nearest = Infinity;
  for (const unit of units) {
    const dx = unit.position.x - listener.x;
    const dz = unit.position.z - listener.z;
    const distance = Math.hypot(dx, dz);
    if (distance < nearest) nearest = distance;
  }
  if (!Number.isFinite(nearest)) return 0;
  const falloff = Math.max(0, 1 - nearest / 160);
  return falloff * falloff;
}
