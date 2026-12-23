/**
 * Minimal Web Audio double for unit tests. It records parameters, sources and
 * connections so station, siren and system wiring can be asserted without an
 * audio device.
 */
export class FakeParam {
  value = 0;
  targets: number[] = [];
  scheduled: { type: string; value: number }[] = [];

  setValueAtTime(value: number): this {
    this.value = value;
    this.scheduled.push({ type: "set", value });
    return this;
  }

  linearRampToValueAtTime(value: number): this {
    this.value = value;
    this.scheduled.push({ type: "linear", value });
    return this;
  }

  exponentialRampToValueAtTime(value: number): this {
    this.value = value;
    this.scheduled.push({ type: "exponential", value });
    return this;
  }

  setTargetAtTime(value: number): this {
    this.value = value;
    this.targets.push(value);
    this.scheduled.push({ type: "target", value });
    return this;
  }

  cancelScheduledValues(): this {
    return this;
  }

  cancelAndHoldAtTime(): this {
    return this;
  }
}

export class FakeNode {
  connections: unknown[] = [];

  connect<T>(destination: T): T {
    this.connections.push(destination);
    return destination;
  }

  disconnect(): void {
    this.connections = [];
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

export class FakeDelay extends FakeNode {
  readonly delayTime = new FakeParam();
}

export class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
}

export class FakeBiquad extends FakeNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
  readonly gain = new FakeParam();
}

export class FakeStereoPanner extends FakeNode {
  readonly pan = new FakeParam();
}

export class FakePanner extends FakeNode {
  panningModel: PanningModelType = "equalpower";
  distanceModel: DistanceModelType = "inverse";
  refDistance = 1;
  maxDistance = 1000;
  rolloffFactor = 1;
  readonly positionX = new FakeParam();
  readonly positionY = new FakeParam();
  readonly positionZ = new FakeParam();

  setPosition(): void {}
}

export class FakeConvolver extends FakeNode {
  buffer: unknown = null;
}

export class FakeWaveShaper extends FakeNode {
  curve: unknown = null;
}

export class FakeAnalyser extends FakeNode {
  fftSize = 1024;
  smoothingTimeConstant = 0.72;
  readonly frequencyBinCount = 512;

  getByteTimeDomainData(array: Uint8Array): void {
    array.fill(128);
  }

  getFloatTimeDomainData(array: Float32Array): void {
    array.fill(0);
  }
}

export class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(private readonly context: FakeAudioContext) {
    super();
  }

  start(at = 0): void {
    this.startedAt = at;
    this.context.started.push(this);
  }

  stop(at = 0): void {
    this.stoppedAt = at;
    this.context.stopped.push(this);
  }

  addEventListener(type: string, listener: () => void): void {
    const listeners = this.listeners.get(type) ?? new Set<() => void>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }
}

export class FakeOscillator extends FakeSource {
  type: OscillatorType = "sine";
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
}

export class FakeBuffer {
  readonly channels: Float32Array[];

  constructor(
    channelCount: number,
    length: number,
    readonly sampleRate: number,
  ) {
    this.channels = Array.from({ length: channelCount }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel] ?? this.channels[0]!;
  }
}

export class FakeAudioContext {
  readonly sampleRate = 8000;
  currentTime = 0;
  state: AudioContextState = "running";
  readonly destination = new FakeNode();
  readonly listener = {
    positionX: new FakeParam(),
    positionY: new FakeParam(),
    positionZ: new FakeParam(),
    forwardX: new FakeParam(),
    forwardY: new FakeParam(),
    forwardZ: new FakeParam(),
    upX: new FakeParam(),
    upY: new FakeParam(),
    upZ: new FakeParam(),
    setPosition(): void {},
    setOrientation(): void {},
  };
  readonly gains: FakeGain[] = [];
  readonly oscillators: FakeOscillator[] = [];
  readonly sources: FakeSource[] = [];
  readonly started: FakeSource[] = [];
  readonly stopped: FakeSource[] = [];
  readonly filters: FakeBiquad[] = [];
  readonly buffers: FakeBuffer[] = [];
  readonly panners: FakeStereoPanner[] = [];

  createGain(): FakeGain {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }

  createDelay(): FakeDelay {
    return new FakeDelay();
  }

  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor();
  }

  createBiquadFilter(): FakeBiquad {
    const filter = new FakeBiquad();
    this.filters.push(filter);
    return filter;
  }

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator(this);
    this.oscillators.push(oscillator);
    this.sources.push(oscillator);
    return oscillator;
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource(this);
    this.sources.push(source);
    return source;
  }

  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    const buffer = new FakeBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  createConvolver(): FakeConvolver {
    return new FakeConvolver();
  }

  createPanner(): FakePanner {
    return new FakePanner();
  }

  createStereoPanner(): FakeStereoPanner {
    const panner = new FakeStereoPanner();
    this.panners.push(panner);
    return panner;
  }

  createAnalyser(): FakeAnalyser {
    return new FakeAnalyser();
  }

  createWaveShaper(): FakeWaveShaper {
    return new FakeWaveShaper();
  }

  async resume(): Promise<void> {}

  async suspend(): Promise<void> {}

  async close(): Promise<void> {
    this.state = "closed";
  }
}
