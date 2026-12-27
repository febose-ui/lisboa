/**
 * An original two-tone horn, the pattern Lisbon's patrol cars use. Direction
 * and distance come from the panner it is connected to, so this class only
 * owns the tone. Its oscillators run while a chase is audible and stop after it.
 */
export class Siren {
  private readonly out: GainNode;
  private readonly depth: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly oscillators: OscillatorNode[] = [];
  private level = 0;
  private released = false;
  private disposed = false;

  constructor(
    private readonly context: BaseAudioContext,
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
      oscillator.start(context.currentTime);
      this.oscillators.push(oscillator);
    }
  }

  get active() {
    return !this.released && !this.disposed;
  }

  /** Loudness from 0 to 1 before distance is applied. */
  set(level: number, now = this.context.currentTime): void {
    const next = Math.max(0, Math.min(1, level));
    if (!this.active || next === this.level) return;
    this.level = next;
    this.out.gain.setTargetAtTime(next * 0.16, now, 0.12);
  }

  /** Fade out, then stop the oscillators once the chase is over. */
  release(now = this.context.currentTime): void {
    if (!this.active) return;
    this.released = true;
    this.out.gain.setTargetAtTime(0, now, 0.12);
    this.oscillators[0]?.addEventListener("ended", () => this.dispose(), { once: true });
    for (const oscillator of this.oscillators) oscillator.stop(now + 0.8);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const oscillator of this.oscillators) {
      if (!this.released) oscillator.stop();
      oscillator.disconnect();
    }
    this.depth.disconnect();
    this.filter.disconnect();
    this.out.disconnect();
  }
}
