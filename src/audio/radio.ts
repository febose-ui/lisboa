import type { RadioNote, RadioRotation, RadioSegment } from "./radio-program";
import { audibleNote, RADIO_FORMATS, RadioProgram } from "./radio-program";
import { clamp, clamp01, midiToFrequency } from "./random";
import { createNoiseBuffer } from "./synth";

/**
 * Contract every music source implements. A later recorded/CC0 station only has
 * to provide the same lifecycle: start scheduling into `destination`, report
 * `nowPlaying`, and release its nodes on `dispose`.
 */
export interface RadioStation {
  readonly id: string;
  readonly name: string;
  readonly frequencyMhz: number;
  readonly tagline: string;
  readonly nowPlaying: RadioSegment | null;
  /** Programme position, for stations that carry on after a retune. */
  readonly rotation?: RadioRotation;
  onProgram(listener: (segment: RadioSegment) => void): () => void;
  start(context: BaseAudioContext, destination: AudioNode, startAt: number): void;
  update(now: number): void;
  stop(): void;
  dispose(): void;
}

export interface RadioStationFactory {
  readonly id: string;
  readonly name: string;
  readonly frequencyMhz: number;
  readonly tagline: string;
  create(rotation?: RadioRotation): RadioStation;
}

function sustainEnvelope(
  param: AudioParam,
  at: number,
  peak: number,
  duration: number,
  attack: number,
  release: number,
): void {
  const safeDuration = Math.max(0.12, duration);
  const safeAttack = Math.min(attack, safeDuration * 0.5);
  const safeRelease = Math.min(release, safeDuration * 0.6);
  param.setValueAtTime(0, at);
  param.linearRampToValueAtTime(Math.max(0.0001, peak), at + safeAttack);
  param.setValueAtTime(Math.max(0.0001, peak), at + safeDuration - safeRelease);
  param.exponentialRampToValueAtTime(0.0001, at + safeDuration);
  param.setValueAtTime(0, at + safeDuration + 0.01);
}

/**
 * An original procedural station. Music, ads and DJ stings
 * are synthesised note by note; no recorded music or voice samples are used.
 */
class SynthStation implements RadioStation {
  readonly id: string;
  readonly name: string;
  readonly frequencyMhz: number;
  readonly tagline: string;
  private readonly program: RadioProgram;
  private readonly listeners = new Set<(segment: RadioSegment) => void>();
  private readonly activeSources = new Set<AudioScheduledSourceNode>();
  private readonly cleanup: AudioNode[] = [];
  private context: BaseAudioContext | null = null;
  private output: GainNode | null = null;
  private delay: DelayNode | null = null;
  private delaySend: GainNode | null = null;
  private bedSource: AudioBufferSourceNode | null = null;
  private segments: RadioSegment[] = [];
  private current: RadioSegment | null = null;
  private lastScheduledAt = 0;
  private disposed = false;
  private playing = false;

  constructor(
    private readonly format: (typeof RADIO_FORMATS)[number],
    private readonly initialRotation?: RadioRotation,
  ) {
    this.id = format.id;
    this.name = format.name;
    this.frequencyMhz = format.frequencyMhz;
    this.tagline = format.tagline;
    this.program = new RadioProgram({ format, rotation: initialRotation });
  }

  get rotation(): RadioRotation {
    return this.program.rotation;
  }

  get nowPlaying(): RadioSegment | null {
    return this.current;
  }

  onProgram(listener: (segment: RadioSegment) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(context: BaseAudioContext, destination: AudioNode, startAt: number): void {
    if (this.disposed || this.context) return;
    this.context = context;
    this.program.reset(startAt, this.initialRotation);
    this.lastScheduledAt = startAt;
    const output = context.createGain();
    output.gain.value = this.format.level;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    output.connect(compressor).connect(destination);
    this.output = output;
    this.cleanup.push(output, compressor);

    const delay = context.createDelay(1);
    delay.delayTime.value = 0.29;
    const feedback = context.createGain();
    feedback.gain.value = 0.24;
    const wet = context.createGain();
    wet.gain.value = 0.2;
    const send = context.createGain();
    send.gain.value = 1;
    send.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(output);
    this.delay = delay;
    this.delaySend = send;
    this.cleanup.push(delay, feedback, wet, send);

    const bed = context.createBufferSource();
    bed.buffer = createNoiseBuffer(context, 3, "pink", `${this.id}-vinyl`);
    bed.loop = true;
    const bedFilter = context.createBiquadFilter();
    bedFilter.type = "lowpass";
    bedFilter.frequency.value = 2600;
    const bedGain = context.createGain();
    bedGain.gain.value = 0.012;
    bed.connect(bedFilter).connect(bedGain).connect(output);
    bed.start(startAt);
    this.bedSource = bed;
    this.cleanup.push(bed, bedFilter, bedGain);
    this.playing = true;
    this.update(startAt);
  }

  update(now: number): void {
    if (!this.playing || this.disposed || !this.context) return;
    for (const segment of this.program.segmentsUntil(now, 2.5)) this.segments.push(segment);
    const horizon = now + 1.2;
    for (const segment of this.segments) {
      for (const note of segment.notes) {
        if (note.at < this.lastScheduledAt) continue;
        if (note.at > horizon) break;
        if (note.at >= now - 0.05) this.schedule(note);
        // After a stall, start what would still be ringing and drop the rest.
        else if (note.at + note.duration > now + 0.05) this.schedule(audibleNote(note, now + 0.02));
      }
    }
    this.lastScheduledAt = Math.max(this.lastScheduledAt, horizon);
    const active = this.segments.find((segment) => segment.startsAt <= now && now < segment.endsAt);
    if (active && active !== this.current) {
      this.current = active;
      for (const listener of this.listeners) listener(active);
    }
    this.segments = this.segments.filter((segment) => segment.endsAt > now - 3);
  }

  private track(source: AudioScheduledSourceNode): void {
    this.activeSources.add(source);
    source.addEventListener("ended", () => this.activeSources.delete(source));
  }

  private schedule(note: RadioNote): void {
    const context = this.context;
    const output = this.output;
    if (!context || !output) return;
    const at = note.at;
    const gainValue = clamp01(note.gain) * 0.9;
    const frequency = midiToFrequency(note.midi);
    const duration = clamp(note.duration, 0.03, 8);

    switch (note.voice) {
      case "pad": {
        const gain = context.createGain();
        sustainEnvelope(gain.gain, at, gainValue, duration, 0.5, 0.9);
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 1200;
        filter.Q.value = 0.7;
        for (const [type, detune, level] of [
          ["triangle", 0, 1],
          ["sawtooth", 6, 0.45],
        ] as const) {
          const oscillator = context.createOscillator();
          oscillator.type = type;
          oscillator.frequency.value = frequency;
          oscillator.detune.value = detune;
          const levelGain = context.createGain();
          levelGain.gain.value = level;
          oscillator.connect(levelGain).connect(filter);
          oscillator.start(at);
          oscillator.stop(at + duration + 0.05);
          this.track(oscillator);
        }
        filter.connect(gain).connect(output);
        if (this.delaySend) gain.connect(this.delaySend);
        break;
      }
      case "bass": {
        const oscillator = context.createOscillator();
        oscillator.type = "triangle";
        oscillator.frequency.value = frequency;
        const gain = context.createGain();
        sustainEnvelope(gain.gain, at, gainValue * 0.9, duration, 0.02, 0.3);
        oscillator.connect(gain).connect(output);
        oscillator.start(at);
        oscillator.stop(at + duration + 0.05);
        this.track(oscillator);
        break;
      }
      case "lead": {
        const oscillator = context.createOscillator();
        oscillator.type = "triangle";
        oscillator.frequency.value = frequency;
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 2400;
        const gain = context.createGain();
        sustainEnvelope(gain.gain, at, gainValue, duration, 0.015, 0.18);
        oscillator.connect(filter).connect(gain).connect(output);
        oscillator.start(at);
        oscillator.stop(at + duration + 0.05);
        this.track(oscillator);
        if (this.delaySend) gain.connect(this.delaySend);
        break;
      }
      case "pluck": {
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(4900, at);
        filter.frequency.exponentialRampToValueAtTime(500, at + duration);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(gainValue, at + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        filter.connect(gain).connect(output);
        if (this.delaySend) gain.connect(this.delaySend);
        for (const [type, cents] of [
          ["triangle", -4],
          ["sawtooth", 4],
        ] as const) {
          const oscillator = context.createOscillator();
          oscillator.type = type;
          oscillator.frequency.value = frequency;
          oscillator.detune.value = cents;
          oscillator.connect(filter);
          oscillator.start(at);
          oscillator.stop(at + duration + 0.01);
          this.track(oscillator);
        }
        break;
      }
      case "bell": {
        for (const [partial, level] of [
          [1, 1],
          [2.01, 0.35],
        ] as const) {
          const oscillator = context.createOscillator();
          oscillator.type = "sine";
          oscillator.frequency.value = frequency * partial;
          const gain = context.createGain();
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(gainValue * level, at + 0.005);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
          oscillator.connect(gain).connect(output);
          oscillator.start(at);
          oscillator.stop(at + duration + 0.05);
          this.track(oscillator);
        }
        break;
      }
      case "kick": {
        const oscillator = context.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(130, at);
        oscillator.frequency.exponentialRampToValueAtTime(46, at + 0.24);
        const gain = context.createGain();
        gain.gain.setValueAtTime(gainValue, at);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
        oscillator.connect(gain).connect(output);
        oscillator.start(at);
        oscillator.stop(at + 0.34);
        this.track(oscillator);
        break;
      }
      case "snare":
      case "hat": {
        const source = context.createBufferSource();
        source.buffer = this.noiseBuffer(context);
        const filter = context.createBiquadFilter();
        filter.type = note.voice === "snare" ? "bandpass" : "highpass";
        filter.frequency.value = note.voice === "snare" ? 1800 : 6500;
        filter.Q.value = note.voice === "snare" ? 0.8 : 0.5;
        const gain = context.createGain();
        const decay = note.voice === "snare" ? 0.16 : 0.05;
        gain.gain.setValueAtTime(gainValue, at);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
        source.connect(filter).connect(gain).connect(output);
        source.start(at, 0, decay + 0.03);
        this.track(source);
        break;
      }
    }
  }

  private sharedNoise: AudioBuffer | null = null;

  private noiseBuffer(context: BaseAudioContext): AudioBuffer {
    if (!this.sharedNoise) {
      this.sharedNoise = createNoiseBuffer(context, 1, "white", `${this.id}-percussion`);
    }
    return this.sharedNoise;
  }

  stop(): void {
    this.playing = false;
    for (const source of this.activeSources) {
      try {
        source.stop();
      } catch {
        // Already ended.
      }
    }
    this.activeSources.clear();
    try {
      this.bedSource?.stop();
    } catch {
      // Already stopped.
    }
    this.bedSource = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.listeners.clear();
    for (const node of this.cleanup) node.disconnect();
    this.cleanup.length = 0;
    this.output = null;
    this.delay = null;
    this.delaySend = null;
    this.context = null;
  }
}

/** Factory intended for `RadioDeck.register`. */
export const RADIO_STATIONS = RADIO_FORMATS.map((format): RadioStationFactory => ({
  id: format.id,
  name: format.name,
  frequencyMhz: format.frequencyMhz,
  tagline: format.tagline,
  create: (rotation) => new SynthStation(format, rotation),
}));
export const VAGA_STATION = RADIO_STATIONS[0]!;

export interface RadioDeckOptions {
  readonly fadeSeconds?: number;
  readonly volume?: number;
}

// Piecewise linear ramps remain interruptible during rapid tuning. A
// single setValueCurveAtTime cannot be cancelled reliably on older WebKit.
export function crossfadeGain(fraction: number, incoming: boolean) {
  const t = clamp01(fraction);
  return incoming ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2);
}

interface Slot {
  readonly startedAt: number;
  readonly station: RadioStation;
  readonly gain: GainNode;
  readonly unsubscribe: () => void;
  disposeAt: number;
}

/**
 * Holds up to any number of stations, crossfades between them and forwards the
 * current program metadata.
 */
export class RadioDeck {
  private readonly context: BaseAudioContext;
  private readonly master: GainNode;
  private readonly factories = new Map<string, RadioStationFactory>();
  private slots: Slot[] = [];
  private active: Slot | null = null;
  private readonly listeners = new Set<(segment: RadioSegment) => void>();
  private readonly rotations = new Map<string, RadioRotation>();
  private readonly fadeSeconds: number;
  private volumeValue: number;
  private disposed = false;

  constructor(context: BaseAudioContext, destination: AudioNode, options: RadioDeckOptions = {}) {
    this.context = context;
    this.master = context.createGain();
    this.volumeValue = options.volume ?? 0.8;
    this.master.gain.value = this.volumeValue;
    this.master.connect(destination);
    this.fadeSeconds = options.fadeSeconds ?? 0.7;
  }

  register(factory: RadioStationFactory): void {
    this.factories.set(factory.id, factory);
  }

  get stations(): readonly RadioStationFactory[] {
    return [...this.factories.values()];
  }

  get currentStation(): RadioStation | null {
    return this.active?.station ?? null;
  }

  get nowPlaying(): RadioSegment | null {
    return this.active?.station.nowPlaying ?? null;
  }

  get volume(): number {
    return this.volumeValue;
  }

  onProgram(listener: (segment: RadioSegment) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  play(id: string): boolean {
    if (this.disposed) return false;
    if (this.active?.station.id === id) return true;
    const factory = this.factories.get(id);
    if (!factory) return false;
    const now = this.context.currentTime;
    if (this.active) this.fadeOut(this.active, now);
    const station = factory.create(this.rotations.get(id));
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, now);
    this.fade(gain.gain, now, true, 1);
    gain.connect(this.master);
    const unsubscribe = station.onProgram((segment) => {
      for (const listener of this.listeners) listener(segment);
    });
    const slot: Slot = {
      startedAt: now,
      station,
      gain,
      unsubscribe,
      disposeAt: Number.POSITIVE_INFINITY,
    };
    this.slots.push(slot);
    this.active = slot;
    station.start(this.context, gain, now);
    return true;
  }

  next(): string | null {
    const ids = [...this.factories.keys()];
    if (ids.length === 0) return null;
    const index = this.active ? ids.indexOf(this.active.station.id) : -1;
    const nextId = ids[(index + 1) % ids.length] ?? null;
    if (nextId) this.play(nextId);
    return nextId;
  }

  stop(): void {
    if (this.active) {
      this.fadeOut(this.active, this.context.currentTime);
      this.active = null;
    }
  }

  setVolume(value: number): void {
    this.volumeValue = clamp01(value);
    this.master.gain.setTargetAtTime(this.volumeValue, this.context.currentTime, 0.08);
  }

  update(now: number): void {
    if (this.disposed) return;
    for (const slot of this.slots) {
      if (slot.disposeAt === Number.POSITIVE_INFINITY) slot.station.update(now);
    }
    const expired = this.slots.filter((slot) => now >= slot.disposeAt);
    if (expired.length === 0) return;
    for (const slot of expired) {
      slot.station.dispose();
      slot.gain.disconnect();
    }
    this.slots = this.slots.filter((slot) => now < slot.disposeAt);
  }

  private fade(param: AudioParam, now: number, incoming: boolean, peak: number) {
    for (let i = 1; i <= 16; i++)
      param.linearRampToValueAtTime(
        peak * crossfadeGain(i / 16, incoming),
        now + (this.fadeSeconds * i) / 16,
      );
  }

  private fadeOut(slot: Slot, now: number): void {
    slot.unsubscribe();
    // A station nobody heard, skipped while the clock stood still, keeps its place.
    const { rotation } = slot.station;
    if (rotation && now > slot.startedAt) this.rotations.set(slot.station.id, rotation);
    // In the pause menu the AudioContext clock stands still. Discard
    // unheard stations immediately if the player browses the dial.
    if (now === slot.startedAt) {
      slot.station.dispose();
      slot.gain.disconnect();
      this.slots = this.slots.filter((candidate) => candidate !== slot);
      return;
    }
    const param = slot.gain.gain;
    if (typeof param.cancelAndHoldAtTime === "function") {
      param.cancelAndHoldAtTime(now);
    } else {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
    }
    const peak =
      this.fadeSeconds > 0 ? crossfadeGain((now - slot.startedAt) / this.fadeSeconds, true) : 1;
    this.fade(param, now, false, peak);
    slot.disposeAt = now + this.fadeSeconds + 0.1;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.slots) {
      slot.unsubscribe();
      slot.station.dispose();
      slot.gain.disconnect();
    }
    this.slots = [];
    this.active = null;
    this.listeners.clear();
    this.master.disconnect();
  }
}
