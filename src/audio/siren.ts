/** An original two-tone horn, the pattern Lisbon's patrol cars use. */
export class Siren {
  private readonly out: GainNode;
  private readonly oscillators: OscillatorNode[] = [];

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
  ) {
    this.out = context.createGain();
    this.out.gain.value = 0;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1500;
    const tone = context.createOscillator();
    tone.type = "square";
    tone.frequency.value = 510;
    // A slow square wave swaps between the two notes.
    const swap = context.createOscillator();
    swap.type = "square";
    swap.frequency.value = 0.9;
    const depth = context.createGain();
    depth.gain.value = 75;
    swap.connect(depth).connect(tone.frequency);
    tone.connect(filter).connect(this.out).connect(destination);
    for (const oscillator of [tone, swap]) {
      oscillator.start();
      this.oscillators.push(oscillator);
    }
  }

  /** Loudness from 0 to 1. */
  set(level: number): void {
    this.out.gain.setTargetAtTime(level * 0.12, this.context.currentTime, 0.12);
  }

  dispose(): void {
    for (const oscillator of this.oscillators) oscillator.stop();
    this.out.disconnect();
  }
}
