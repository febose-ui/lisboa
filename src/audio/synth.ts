import type { Vec3 } from "../contracts";
import { clamp, createRandom } from "./random";

export type NoiseColor = "white" | "pink" | "brown";

/**
 * Procedural noise bed. Every buffer is generated from the seeded PRNG, so the
 * ambience has no recorded assets and is identical between runs.
 */
export function createNoiseBuffer(
  context: BaseAudioContext,
  seconds: number,
  color: NoiseColor,
  seed: string | number,
): AudioBuffer {
  const length = Math.max(64, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  const random = createRandom(seed);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let brown = 0;

  for (let index = 0; index < length; index += 1) {
    const white = random.next() * 2 - 1;
    if (color === "white") {
      data[index] = white * 0.55;
    } else if (color === "pink") {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[index] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
      b6 = white * 0.115926;
    } else {
      brown = (brown + 0.02 * white) / 1.02;
      data[index] = brown * 3.2;
    }
  }
  return buffer;
}

/** Small stereo impulse response for the Tagus/open-street send. */
export function createImpulseResponse(
  context: BaseAudioContext,
  seconds: number,
  seed: string | number,
): AudioBuffer {
  const length = Math.max(128, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(2, length, context.sampleRate);
  const random = createRandom(seed);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    const preDelay = Math.floor(context.sampleRate * 0.012);
    for (let index = 0; index < length; index += 1) {
      if (index < preDelay) {
        data[index] = 0;
        continue;
      }
      const progress = (index - preDelay) / (length - preDelay);
      const decay = (1 - progress) ** 2.6;
      data[index] = (random.next() * 2 - 1) * decay * 0.6;
    }
  }
  return buffer;
}

export function noiseSource(
  context: BaseAudioContext,
  buffer: AudioBuffer,
  startedAt: number,
): AudioBufferSourceNode {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start(startedAt);
  return source;
}

export function setPannerPosition(
  panner: PannerNode,
  position: Vec3,
  time: number,
  smooth = 0.05,
): void {
  if (panner.positionX) {
    panner.positionX.setTargetAtTime(position.x, time, smooth);
    panner.positionY.setTargetAtTime(position.y, time, smooth);
    panner.positionZ.setTargetAtTime(position.z, time, smooth);
  } else {
    panner.setPosition(position.x, position.y, position.z);
  }
}

export function createPanner(context: BaseAudioContext, position: Vec3): PannerNode {
  const panner = context.createPanner();
  panner.panningModel = "equalpower";
  panner.distanceModel = "inverse";
  panner.refDistance = 22;
  panner.maxDistance = 800;
  panner.rolloffFactor = 0.9;
  setPannerPosition(panner, position, 0, 0.0001);
  return panner;
}

/** Keep the AudioListener facing wherever the player/camera looks. */
export function setListenerTransform(context: AudioContext, position: Vec3, heading: number): void {
  const listener = context.listener;
  const forwardX = -Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  const time = context.currentTime;
  if (listener.positionX) {
    listener.positionX.setTargetAtTime(position.x, time, 0.03);
    listener.positionY.setTargetAtTime(position.y, time, 0.03);
    listener.positionZ.setTargetAtTime(position.z, time, 0.03);
    listener.forwardX.setTargetAtTime(forwardX, time, 0.03);
    listener.forwardY.setTargetAtTime(0, time, 0.03);
    listener.forwardZ.setTargetAtTime(forwardZ, time, 0.03);
    listener.upX.setTargetAtTime(0, time, 0.03);
    listener.upY.setTargetAtTime(1, time, 0.03);
    listener.upZ.setTargetAtTime(0, time, 0.03);
  } else {
    listener.setPosition(position.x, position.y, position.z);
    listener.setOrientation(forwardX, 0, forwardZ, 0, 1, 0);
  }
}

export interface CueOutput {
  readonly input: GainNode;
  readonly output: StereoPannerNode;
  readonly gain: GainNode;
}

/**
 * Cheap one-shot cue output: equal-power stereo pan plus distance attenuation
 * and a lowpass that opens as the source gets closer.
 */
export function createCueOutput(
  context: BaseAudioContext,
  destination: AudioNode,
  options: { pan: number; distance: number; gain: number; air?: number },
): CueOutput {
  const input = context.createGain();
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  const closeness = clamp(1 - options.distance / 420, 0.12, 1);
  filter.frequency.value = 1800 + closeness * 9000;
  filter.Q.value = 0.6;
  const gain = context.createGain();
  const attenuation = (options.air ?? 1) / (1 + options.distance / 55);
  gain.gain.value = options.gain * attenuation;
  const panner = context.createStereoPanner();
  panner.pan.value = clamp(options.pan, -1, 1);
  input.connect(filter).connect(gain).connect(panner).connect(destination);
  return { input, output: panner, gain };
}

/** Short exponential envelope helper for one-shot oscillators and noise. */
export function applyEnvelope(
  param: AudioParam,
  at: number,
  peak: number,
  attack: number,
  decay: number,
): void {
  const safePeak = Math.max(0.0001, peak);
  param.setValueAtTime(0, at);
  param.linearRampToValueAtTime(safePeak, at + Math.max(0.004, attack));
  param.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.02, attack + decay));
  param.setValueAtTime(0, at + attack + decay + 0.02);
}

export function stopSource(source: AudioScheduledSourceNode, at: number): void {
  source.stop(Math.max(at, 0));
}
