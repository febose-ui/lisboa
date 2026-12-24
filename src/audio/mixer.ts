import { clamp01 } from "./random";

const BUSES = ["ambience", "street", "engine", "dispatch"] as const;
type Bus = (typeof BUSES)[number];
// The fifth bus (radio) already owns a fader in RadioDeck.
export type SoundMix = Readonly<Record<`${Bus}Volume`, number>>;
export const DEFAULT_MIX: SoundMix = {
  ambienceVolume: 1,
  streetVolume: 1,
  engineVolume: 1,
  dispatchVolume: 1,
};

/**
 * Master fader, the gentle bus compressor, then a limiter. Without the last
 * stage a crash during a chase in the rain went past full scale.
 */
export function createMasterChain(context: BaseAudioContext, volume: number) {
  const input = context.createGain();
  input.gain.value = clamp01(volume);
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 20;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.24;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.08;
  // A compressor node adds make-up gain of its own; take the limiter's back out.
  const trim = context.createGain();
  trim.gain.value = 0.77;
  input.connect(compressor).connect(limiter).connect(trim).connect(context.destination);
  return {
    input,
    dispose() {
      for (const node of [input, compressor, limiter, trim]) node.disconnect();
    },
  };
}

export function createMixer(
  context: BaseAudioContext,
  destination: AudioNode,
  mix: SoundMix = DEFAULT_MIX,
) {
  const outputs = {} as Record<Bus, GainNode>;
  for (const name of BUSES) {
    const output = context.createGain();
    output.gain.value = clamp01(mix[`${name}Volume`]);
    output.connect(destination);
    outputs[name] = output;
  }
  return {
    ...outputs,
    setMix(values: SoundMix) {
      for (const name of BUSES)
        outputs[name].gain.setTargetAtTime(
          clamp01(values[`${name}Volume`]),
          context.currentTime,
          0.025,
        );
    },
    dispose() {
      for (const name of BUSES) outputs[name].disconnect();
    },
  };
}
