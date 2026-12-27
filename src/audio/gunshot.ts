import {
  applyEnvelope,
  createCueOutput,
  createNoiseBuffer,
  noiseSource,
  stopSource,
} from "./synth";

/** Same noise every time, so automatic fire does not refill a buffer per shot. */
const cracks = new WeakMap<BaseAudioContext, Partial<Record<GunshotKind, AudioBuffer>>>();
function crack(context: BaseAudioContext, kind: GunshotKind, seconds: number) {
  let buffers = cracks.get(context);
  if (!buffers) cracks.set(context, (buffers = {}));
  return (buffers[kind] ??= createNoiseBuffer(context, seconds, "white", `gunshot-${kind}`));
}

export type GunshotKind = "brisa" | "nortada";

export interface GunshotOptions {
  readonly kind?: GunshotKind;
  /** Stereo pan from -1 (left) to 1 (right). */
  readonly pan?: number;
  /** Distance from the listener in metres; attenuates and darkens the shot. */
  readonly distance?: number;
  readonly gain?: number;
}

/**
 * Original procedural gunshot: a filtered noise crack, a short low thump and a
 * falling energy tick. No recorded assets; every shot is synthesised from the
 * Web Audio graph and stops itself.
 */
export function playGunshot(
  context: BaseAudioContext,
  destination: AudioNode,
  options: GunshotOptions = {},
): void {
  const kind = options.kind ?? "brisa";
  const now = context.currentTime + 0.005;
  const heavy = kind === "nortada";
  const cue = createCueOutput(context, destination, {
    pan: options.pan ?? 0,
    distance: options.distance ?? 0,
    gain: (options.gain ?? 1) * (heavy ? 0.9 : 0.7) * 5.2,
    air: 1,
  });

  const noise = noiseSource(context, crack(context, kind, heavy ? 0.28 : 0.18), now);
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = heavy ? 900 : 1500;
  filter.Q.value = 0.8;
  const noiseGain = context.createGain();
  applyEnvelope(noiseGain.gain, now, heavy ? 0.9 : 0.7, 0.004, heavy ? 0.22 : 0.12);
  noise.connect(filter).connect(noiseGain).connect(cue.input);
  stopSource(noise, now + (heavy ? 0.32 : 0.22));

  const thump = context.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(heavy ? 150 : 220, now);
  thump.frequency.exponentialRampToValueAtTime(heavy ? 55 : 80, now + 0.12);
  const thumpGain = context.createGain();
  applyEnvelope(thumpGain.gain, now, heavy ? 0.55 : 0.35, 0.003, 0.12);
  thump.connect(thumpGain).connect(cue.input);
  thump.start(now);
  stopSource(thump, now + 0.2);

  const tick = context.createOscillator();
  tick.type = "triangle";
  tick.frequency.setValueAtTime(heavy ? 880 : 1320, now);
  tick.frequency.exponentialRampToValueAtTime(heavy ? 220 : 330, now + 0.07);
  const tickGain = context.createGain();
  applyEnvelope(tickGain.gain, now, 0.18, 0.002, 0.07);
  tick.connect(tickGain).connect(cue.input);
  tick.start(now);
  stopSource(tick, now + 0.12);
}
