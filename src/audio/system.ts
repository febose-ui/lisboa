import type {
  ClockState,
  EventBus,
  GameClock,
  Vec3,
  VehicleState,
  WeatherState,
} from "../contracts";
import { playGunshot, type GunshotKind } from "./gunshot";
import { createMasterChain, createMixer, DEFAULT_MIX, type SoundMix } from "./mixer";
import { playCue, type AudioCueName, type CueOptions } from "./cues";
import { DispatchReceiver, type DispatchLine } from "./dispatch";
import { Ambience } from "./ambience";
import { EngineAudio } from "./engine-audio";
import { EngineModel, idleEngineTelemetry } from "./engine-model";
import type { EngineTelemetry } from "./engine-model";
import { AudioLifecycle } from "./lifecycle";
import { RADIO_STATIONS, RadioDeck, VAGA_STATION } from "./radio";
import type { RadioSegment } from "./radio-program";
import { clamp, clamp01 } from "./random";
import { setListenerTransform } from "./synth";
import { StreetAudio, type StreetAudioFrame } from "./street-audio";

export interface AudioSystemOptions {
  readonly events: EventBus;
  /** Optional initial clock; tick events are still consumed from the bus. */
  readonly clock?: GameClock;
  readonly seed?: string | number;
  readonly contextFactory?: () => AudioContext;
  /** Defaults to `window`; pass null to gate manually with `unlock()`. */
  readonly gestureTarget?: EventTarget | null;
  /** Defaults to true. */
  readonly autoUnlock?: boolean;
  /** World position used as the anchor for the river/street/fado layers. */
  readonly origin?: Vec3;
  readonly masterVolume?: number;
  readonly radioVolume?: number;
}

interface AudioGraph {
  readonly context: AudioContext;
  readonly master: GainNode;
  readonly chain: ReturnType<typeof createMasterChain>;
  readonly analyser: AnalyserNode;
  readonly analysisSink: GainNode;
  readonly ambience: Ambience;
  readonly engine: EngineAudio;
  readonly street: StreetAudio;
  readonly deck: RadioDeck;
  readonly mixer: ReturnType<typeof createMixer>;
  readonly dispatch: DispatchReceiver;
}

const DEFAULT_CLOCK: ClockState = {
  day: 1,
  timeOfDay: 15,
  elapsedSeconds: 0,
  weather: { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 },
};

const DEFAULT_ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Single entry point the lead wires into the game loop.
 *
 * - Gesture-gated: no AudioContext exists until `unlock()` or the first gesture.
 * - Event driven: consumes `vehicle:state`, `vehicle:enter/exit`, `player:move`,
 *   `clock:tick`, `weather:change` and `ui:pause` from the shared bus.
 * - Disposable: removes every listener and closes the context.
 *
 * Call `update(deltaSeconds)` once per rendered frame while unlocked. All
 * scheduling is derived from `AudioContext.currentTime`, not wall-clock time.
 */
export class AudioSystem {
  readonly lifecycle: AudioLifecycle;
  private readonly events: EventBus;
  private readonly engineModel = new EngineModel();
  private readonly unsubscribes: (() => void)[] = [];
  private masterVolume: number;
  private mix: SoundMix = DEFAULT_MIX;
  private radioVolume: number;
  private graph: AudioGraph | null = null;
  private clockState: ClockState;
  private vehicleState: VehicleState | null = null;
  private playerVehicleId: string | null = null;
  private inVehicle = false;
  private listener: Vec3;
  private listenerHeading = 0;
  private engineThrottle: number | null = null;
  private telemetry: EngineTelemetry = idleEngineTelemetry();
  private disposed = false;
  private raining: boolean | null = null;

  constructor(options: AudioSystemOptions) {
    this.events = options.events;
    this.masterVolume = clamp01(options.masterVolume ?? 0.82);
    this.radioVolume = clamp01(options.radioVolume ?? 0.75);
    this.clockState = options.clock?.state ?? DEFAULT_CLOCK;
    this.listener = options.origin ?? DEFAULT_ORIGIN;

    const createContext =
      options.contextFactory ??
      (() => {
        if (typeof AudioContext === "undefined") throw new Error("Web Audio is unavailable");
        return new AudioContext({ latencyHint: "interactive" });
      });

    this.lifecycle = new AudioLifecycle({
      createContext,
      gestureTarget: options.gestureTarget,
      autoUnlock: options.autoUnlock,
    });
    this.lifecycle.onChange((state) => {
      if (state === "running" && !this.graph) this.buildGraph(options);
      if (state === "disposed") this.teardownGraph();
    });

    this.subscribe();
  }

  private subscribe(): void {
    const bus = this.events;
    this.unsubscribes.push(
      bus.on("vehicle:state", (state) => {
        // Only follow the car the player entered; other traffic can broadcast
        // state too and must not move the audio listener.
        if (this.playerVehicleId !== null && state.id !== this.playerVehicleId) return;
        this.vehicleState = state;
      }),
      bus.on("vehicle:enter", ({ actorId, vehicleId }) => {
        // Somebody else getting in is not the player driving.
        if (actorId !== "player") return;
        this.playerVehicleId = vehicleId;
        this.inVehicle = true;
        if (this.vehicleState?.id !== vehicleId) this.vehicleState = null;
        this.applyRadioVolume();
      }),
      bus.on("vehicle:exit", ({ actorId, vehicleId }) => {
        if (actorId !== "player") return;
        if (this.playerVehicleId !== null && vehicleId !== this.playerVehicleId) return;
        this.playerVehicleId = null;
        this.inVehicle = false;
        this.vehicleState = null;
        this.applyRadioVolume();
      }),
      bus.on("vehicle:impact", ({ position, severity }) => {
        if (this.lifecycle.state === "running" && severity > 0.02)
          this.graph?.street.impact(position, severity);
      }),
      bus.on("player:move", ({ position, heading }) => {
        if (this.inVehicle) return;
        this.listener = position;
        this.listenerHeading = heading;
      }),
      bus.on("clock:tick", (state) => {
        this.clockState = state;
      }),
      bus.on("weather:change", (weather: WeatherState) => {
        this.clockState = { ...this.clockState, weather };
      }),
      bus.on("ui:pause", ({ paused }) => {
        void (paused ? this.lifecycle.pause() : this.lifecycle.resume());
      }),
    );
  }

  private buildGraph(options: AudioSystemOptions): void {
    const context = this.lifecycle.context as AudioContext | null;
    if (!context) return;
    const chain = createMasterChain(context, this.masterVolume);
    const master = chain.input;

    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    master.connect(analyser);
    // Keep the analyser branch pulled by the graph without making it audible.
    const analysisSink = context.createGain();
    analysisSink.gain.value = 0;
    analyser.connect(analysisSink).connect(context.destination);

    const seed = options.seed ?? "lisboa-audio";
    const mixer = createMixer(context, master, this.mix);
    const dispatch = new DispatchReceiver(context, mixer.dispatch);
    const ambience = new Ambience(context, mixer.ambience, {
      streetBus: mixer.street,
      seed,
      origin: options.origin,
    });
    const engine = new EngineAudio(context, mixer.engine, { seed });
    const street = new StreetAudio(context, mixer.street);
    const deck = new RadioDeck(context, master, { volume: 0, fadeSeconds: 0.8 });
    for (const station of RADIO_STATIONS) deck.register(station);

    this.graph = {
      context,
      master,
      chain,
      analyser,
      analysisSink,
      ambience,
      engine,
      street,
      deck,
      dispatch,
      mixer,
    };
    setListenerTransform(context, this.listener, this.listenerHeading);
    this.applyRadioVolume();
    if (this.radioVolume > 0) deck.next();
  }

  private applyRadioVolume(): void {
    if (!this.graph) return;
    this.graph.deck.setVolume(this.radioVolume * (this.inVehicle ? 1 : 0.5));
    this.graph.engine.setActive(this.inVehicle);
  }

  private teardownGraph(): void {
    const graph = this.graph;
    if (!graph) return;
    this.graph = null;
    graph.ambience.dispose();
    graph.engine.dispose();
    graph.street.dispose();
    graph.deck.dispose();
    graph.dispatch.dispose();
    graph.mixer.dispose();
    graph.chain.dispose();
    graph.analyser.disconnect();
    graph.analysisSink.disconnect();
  }

  get state(): string {
    return this.lifecycle.state;
  }

  get analyser(): AnalyserNode | null {
    return this.graph?.analyser ?? null;
  }

  get radio(): RadioDeck | null {
    return this.graph?.deck ?? null;
  }

  get nowPlaying(): RadioSegment | null {
    return this.graph?.deck.nowPlaying ?? null;
  }

  get engineTelemetry(): EngineTelemetry {
    return this.telemetry;
  }

  get isInVehicle(): boolean {
    return this.inVehicle;
  }

  /** Start audio. Usually triggered by the automatic gesture listener. */
  unlock(): Promise<boolean> {
    return this.lifecycle.unlock();
  }

  pause(): Promise<boolean> {
    return this.lifecycle.pause();
  }

  resume(): Promise<boolean> {
    return this.lifecycle.resume();
  }

  setMix(mix: SoundMix) {
    this.mix = mix;
    this.graph?.mixer.setMix(mix);
  }

  dispatch(line: DispatchLine) {
    if (this.lifecycle.state === "running") this.graph?.dispatch.play(line);
  }

  setMasterVolume(value: number): void {
    this.masterVolume = clamp01(value);
    if (this.graph)
      this.graph.master.gain.setTargetAtTime(
        this.masterVolume,
        this.graph.context.currentTime,
        0.08,
      );
  }

  setRadioVolume(value: number): void {
    this.radioVolume = clamp01(value);
    this.applyRadioVolume();
  }

  setRadioEnabled(enabled: boolean, stationId = VAGA_STATION.id): void {
    const deck = this.graph?.deck;
    if (!deck) return;
    if (enabled && !deck.currentStation) deck.play(stationId);
    if (!enabled) deck.stop();
  }

  setRadioStation(id: string): boolean {
    return this.graph?.deck.play(id) ?? false;
  }

  /**
   * A short feedback cue: mission chimes, doors, the shutter. With a position
   * it belongs to the street bus and is panned and attenuated from the
   * listener. Cues are dropped while paused or locked, so none fire on resume.
   */
  cue(name: AudioCueName, options: CueOptions & { readonly position?: Vec3 } = {}): void {
    const graph = this.graph;
    if (!graph || this.lifecycle.state !== "running") return;
    const { position, ...rest } = options;
    if (!position) return playCue(graph.context, graph.master, name, rest);
    const { pan, gain } = this.spatialCue(position);
    playCue(graph.context, graph.mixer.street, name, {
      ...rest,
      pan,
      gain: (rest.gain ?? 1) * Math.min(1, gain * 1.4),
    });
  }

  /** Manually trigger the player horn; W09 can call this from its horn input. */
  honk(position?: Vec3): void {
    const graph = this.graph;
    if (!graph) return;
    if (!position) {
      graph.ambience.honk(graph.context.currentTime + 0.01);
    } else {
      const { pan, gain } = this.spatialCue(position);
      graph.ambience.honk(graph.context.currentTime + 0.01, pan, gain * 0.75);
    }
  }

  /** A tram bell at a world position, panned and attenuated from the listener. */
  bell(position: Vec3): void {
    const graph = this.graph;
    if (!graph) return;
    const { pan, gain } = this.spatialCue(position);
    graph.ambience.bell(graph.context.currentTime + 0.01, pan, gain);
  }

  /** One synthesised shot on the street bus, panned and dulled by distance. */
  gunshot(position: Vec3, kind: GunshotKind): void {
    const graph = this.graph;
    if (!graph || this.lifecycle.state !== "running") return;
    const { x, z } = this.listener;
    playGunshot(graph.context, graph.mixer.street, {
      kind,
      pan: this.spatialCue(position).pan,
      distance: Math.hypot(position.x - x, position.z - z),
      gain: 0.34,
    });
  }

  private spatialCue(position: Vec3) {
    const listener = this.listener;
    const dx = position.x - listener.x;
    const dz = position.z - listener.z;
    const distance = Math.hypot(dx, dz);
    const rightX = Math.cos(this.listenerHeading);
    const rightZ = -Math.sin(this.listenerHeading);
    const pan = distance > 0.1 ? (dx * rightX + dz * rightZ) / distance : 0;
    const gain = 0.7 / (1 + distance / 12);
    return { pan, gain };
  }

  nextRadioStation(): string | null {
    return this.graph?.deck.next() ?? null;
  }

  /** Optional throttle hint from the vehicle controller; `null` uses measured acceleration. */
  setEngineThrottle(throttle: number | null): void {
    this.engineThrottle = throttle === null ? null : clamp01(throttle);
  }

  setListener(position: Vec3, heading: number): void {
    this.listener = position;
    this.listenerHeading = heading;
  }

  setVehicle(state: VehicleState | null): void {
    this.vehicleState = state;
    this.playerVehicleId = state?.id ?? null;
    this.inVehicle = state ? state.driverId === "player" : false;
    this.applyRadioVolume();
  }

  /** Call once per frame after the simulation step. */
  update(deltaSeconds: number, street?: StreetAudioFrame): void {
    const graph = this.graph;
    if (!graph || this.lifecycle.state !== "running") return;
    const now = graph.context.currentTime;
    const dt = clamp(deltaSeconds, 1 / 240, 0.1);
    const vehicle = this.vehicleState;
    const speedMps = vehicle?.speedMps ?? 0;
    this.telemetry = this.engineModel.update(
      {
        speedMps,
        throttle: this.engineThrottle ?? undefined,
        brake: street?.tyreSlip ?? 0,
      },
      dt,
    );

    const position = this.inVehicle && vehicle ? vehicle.position : this.listener;
    const heading = this.inVehicle && vehicle ? vehicle.heading : this.listenerHeading;
    setListenerTransform(graph.context, position, heading);
    graph.engine.setPosition(vehicle?.position ?? position);
    graph.engine.update(now, this.telemetry, street?.tyreSlip, street?.stoneContact);
    graph.street.update(dt, now, street ?? {});

    graph.ambience.update(now, {
      timeOfDay: this.clockState.timeOfDay,
      weather: this.clockState.weather,
      inVehicle: this.inVehicle,
      listener: position,
      heading,
      speedMps: this.inVehicle ? Math.abs(speedMps) : 0,
      shore: street?.shore,
      crowdDensity: street?.crowdDensity,
      buskerDistance: street?.buskerDistance,
      district: street?.district,
    });
    this.weatherCue(this.clockState.weather);

    graph.deck.update(now);
  }

  /** The first drops, and the last ones, when a front passes over. */
  private weatherCue({ precipitation }: WeatherState): void {
    const raining = precipitation > (this.raining ? 0.12 : 0.3);
    if (this.raining === raining) return;
    const first = this.raining === null;
    this.raining = raining;
    if (first) return;
    this.cue(raining ? "rain-start" : "rain-stop");
    if (raining) this.cue("wind-gust", { gain: 0.6 });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    this.unsubscribes.length = 0;
    this.teardownGraph();
    await this.lifecycle.dispose();
  }
}

export function createAudioSystem(options: AudioSystemOptions): AudioSystem {
  return new AudioSystem(options);
}
