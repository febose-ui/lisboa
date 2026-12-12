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
