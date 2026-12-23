import type { Vec3 } from "../contracts";

/** An original two-tone horn, the pattern Lisbon's patrol cars use. */
export class Siren {
  private readonly out: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly filter: BiquadFilterNode;
  private readonly depth: GainNode;
  private readonly oscillators: OscillatorNode[] = [];
  private released = false;
  private disposed = false;

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
  ) {
    this.out = context.createGain();
    this.out.gain.value = 0;
    this.filter = context.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 1500;
    this.panner = context.createStereoPanner();
    this.panner.pan.value = 0;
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
    tone.connect(this.filter).connect(this.panner).connect(this.out).connect(destination);
    for (const oscillator of [tone, swap]) {
      oscillator.start();
      this.oscillators.push(oscillator);
    }
  }

  /** Loudness from 0 to 1 and stereo position from -1 (left) to 1 (right). */
  set(level: number, pan = 0): void {
    if (this.released || this.disposed) return;
    const loudness = Math.max(0, Math.min(1, level));
    const position = Math.max(-1, Math.min(1, pan));
    const now = this.context.currentTime;
    this.out.gain.setTargetAtTime(loudness * 0.12, now, 0.12);
    this.panner.pan.setTargetAtTime(position, now, 0.15);
  }

  /** Fade out and stop the oscillators once the chase is over. */
  release(): void {
    if (this.released || this.disposed) return;
    this.released = true;
    const now = this.context.currentTime;
    this.out.gain.setTargetAtTime(0, now, 0.12);
    for (const oscillator of this.oscillators) {
      try {
        oscillator.stop(now + 0.6);
      } catch {
        // Already stopped.
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.released = true;
    for (const oscillator of this.oscillators) {
      try {
        oscillator.stop();
      } catch {
        // Already stopped.
      }
      oscillator.disconnect();
    }
    this.depth.disconnect();
    this.filter.disconnect();
    this.panner.disconnect();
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

/**
 * Stereo position of the nearest unit relative to the listener's heading.
 * Right is (cos heading, -sin heading), matching the camera and panners.
 */
export function sirenPan(
  listener: Vec3,
  heading: number,
  units: readonly { readonly position: Vec3 }[],
): number {
  let nearest: Vec3 | undefined;
  let best = Infinity;
  for (const unit of units) {
    const distance = Math.hypot(unit.position.x - listener.x, unit.position.z - listener.z);
    if (distance < best) {
      best = distance;
      nearest = unit.position;
    }
  }
  if (!nearest || best < 0.5) return 0;
  const dx = nearest.x - listener.x;
  const dz = nearest.z - listener.z;
  const rightX = Math.cos(heading);
  const rightZ = -Math.sin(heading);
  return Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / best));
}
