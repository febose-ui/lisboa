import { playGunshot, type GunshotKind } from "./gunshot";
import {
  playCue,
  playFootstep,
  RideHum,
  type AudioCueName,
  type CueOptions,
  type FootstepOptions,
  type FootstepSurface,
  type RideHumKind,
} from "./cues";
import { Siren, sirenPan } from "./siren";
import type {
  ClockState,
  EventBus,
  GameClock,
  Vec3,
  VehicleState,
  WeatherState,
} from "../contracts";
import { Ambience } from "./ambience";
import { EngineAudio } from "./engine-audio";
import { EngineModel, idleEngineTelemetry } from "./engine-model";
import type { EngineTelemetry } from "./engine-model";
import { AudioLifecycle } from "./lifecycle";
import { RadioDeck, RADIO_STATION_FACTORIES } from "./radio";
import { districtAt } from "../world/districts";
import type { RadioSegment } from "./radio-program";
import { clamp, clamp01 } from "./random";
import { precipitationOf } from "./ambience-plan";
import { setListenerTransform } from "./synth";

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
  readonly compressor: DynamicsCompressorNode;
  readonly limiter: DynamicsCompressorNode;
  readonly analyser: AnalyserNode;
  readonly analysisSink: GainNode;
  readonly ambience: Ambience;
  readonly engine: EngineAudio;
  readonly deck: RadioDeck;
}

const DEFAULT_CLOCK: ClockState = {
  day: 1,
  timeOfDay: 15,
  elapsedSeconds: 0,
  weather: { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 },
};

const DEFAULT_ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

/** Slow beds and the radio schedule are refreshed at this rate, not every frame. */
export const AMBIENCE_INTERVAL_SECONDS = 0.1;
export const RADIO_INTERVAL_SECONDS = 0.1;

/** District at a listener position, from the same weights as facades and HUD. */
export function listenerDistrict(position: Vec3): string {
  return districtAt({ x: position.x, z: position.z }).id;
}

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
  private siren: Siren | null = null;
  private sirenLevel = 0;
  private sirenReleased = true;
  private readonly policePositions = new Map<string, { position: Vec3; seen: number }>();
  private vehicleEvents = 0;
  private rideHum: RideHum | null = null;
  private rideKind: RideHumKind | null = null;
  private rideLevel = 0;
  private weatherKey: string | null = null;
  private ambienceAt = Number.NEGATIVE_INFINITY;
  private radioAt = Number.NEGATIVE_INFINITY;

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
        // Remember patrol cars for the siren's stereo direction.
        if (state.type === "police") {
          this.vehicleEvents += 1;
          this.policePositions.set(state.id, {
            position: state.position,
            seen: this.vehicleEvents,
          });
          for (const [id, entry] of this.policePositions) {
            if (this.vehicleEvents - entry.seen > 240) this.policePositions.delete(id);
          }
          if (this.policePositions.size > 16) {
            const oldest = this.policePositions.keys().next().value;
            if (oldest !== undefined) this.policePositions.delete(oldest);
          }
        }
        // Only follow the car the player entered; other traffic can broadcast
        // state too and must not move the audio listener.
        if (this.playerVehicleId !== null && state.id !== this.playerVehicleId) return;
        this.vehicleState = state;
      }),
      bus.on("vehicle:enter", ({ actorId, vehicleId }) => {
        // Parking another character in the car is not the player driving it.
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
    const master = context.createGain();
    master.gain.value = this.masterVolume;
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
    master.connect(compressor).connect(limiter).connect(context.destination);

    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    master.connect(analyser);
    // Keep the analyser branch pulled by the graph without making it audible.
    const analysisSink = context.createGain();
    analysisSink.gain.value = 0;
    analyser.connect(analysisSink).connect(context.destination);

    const seed = options.seed ?? "lisboa-audio";
    const ambience = new Ambience(context, master, {
      seed,
      origin: options.origin,
    });
    const engine = new EngineAudio(context, master, { seed });
    const deck = new RadioDeck(context, master, { volume: 0, fadeSeconds: 0.8 });
    for (const station of RADIO_STATION_FACTORIES) deck.register(station);
    deck.play(RADIO_STATION_FACTORIES[0]?.id ?? "vaga");

    this.graph = {
      context,
      master,
      compressor,
      limiter,
      analyser,
      analysisSink,
      ambience,
      engine,
      deck,
    };
    setListenerTransform(context, this.listener, this.listenerHeading);
    this.applyRadioVolume();
    this.weatherKey = null;
    if (this.rideKind) {
      this.rideHum = new RideHum(context, master);
      this.rideHum.set(this.rideKind, this.rideLevel);
    }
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
    this.siren?.dispose();
    this.siren = null;
    this.sirenReleased = true;
    this.rideHum?.dispose();
    this.rideHum = null;
    graph.ambience.dispose();
    graph.engine.dispose();
    graph.deck.dispose();
    graph.master.disconnect();
    graph.compressor.disconnect();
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

  setRadioStation(id: string): boolean {
    return this.graph?.deck.play(id) ?? false;
  }

  /** Manually trigger the player horn; W09 can call this from its horn input. */
  honk(): void {
    const graph = this.graph;
    if (!graph) return;
    graph.ambience.honk(graph.context.currentTime + 0.01);
  }

  /** Loudness of a police siren nearby, 0 to 1. */
  setSiren(level: number): void {
    const graph = this.graph;
    if (!graph) return;
    const loudness = clamp01(level);
    const pan = this.currentSirenPan();
    if (loudness > 0) {
      if (!this.siren || this.sirenReleased) {
        this.siren?.dispose();
        this.siren = new Siren(graph.context, graph.master);
        this.sirenReleased = false;
      }
      this.siren.set(loudness, pan);
    } else if (this.siren && !this.sirenReleased) {
      this.siren.set(0, pan);
      this.siren.release();
      this.sirenReleased = true;
    }
    this.sirenLevel = loudness;
  }

  /** Where the listener hears from right now: the car while driving, else the player. */
  private spatialListener(): { position: Vec3; heading: number } {
    const vehicle = this.inVehicle ? this.vehicleState : null;
    if (vehicle) return { position: vehicle.position, heading: vehicle.heading };
    return { position: this.listener, heading: this.listenerHeading };
  }

  /** Stereo pan for a world position relative to the current listener. */
  private worldPan(position: Vec3): { pan: number; distance: number } {
    const { position: listener, heading } = this.spatialListener();
    const dx = position.x - listener.x;
    const dz = position.z - listener.z;
    const distance = Math.hypot(dx, dz);
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);
    const pan = distance > 0.1 ? (dx * rightX + dz * rightZ) / distance : 0;
    return { pan, distance };
  }

  private currentSirenPan(): number {
    if (this.policePositions.size === 0) return 0;
    const { position, heading } = this.spatialListener();
    return sirenPan(position, heading, [...this.policePositions.values()]);
  }

  /** A tram bell at a world position, panned and attenuated from the listener. */
  bell(position: Vec3): void {
    const graph = this.graph;
    if (!graph) return;
    const { pan, distance } = this.worldPan(position);
    const gain = 0.7 / (1 + distance / 12);
    graph.ambience.bell(graph.context.currentTime + 0.01, pan, gain);
  }

  /**
   * A short non-positional cue (mission stingers, doors, lift chimes, UI
   * feedback, weather transitions). Ignored while paused or locked so cues
   * never pile up and fire on resume.
   */
  cue(name: AudioCueName, options: CueOptions = {}): void {
    const graph = this.graph;
    if (!graph || this.lifecycle.state !== "running") return;
    playCue(graph.context, graph.master, name, options);
  }

  /** A player footstep on the given street material. */
  footstep(surface: FootstepSurface, options: FootstepOptions = {}): void {
    const graph = this.graph;
    if (!graph || this.lifecycle.state !== "running") return;
    playFootstep(graph.context, graph.master, surface, options);
  }

  /** Continuous hum while riding a lift, funicular or tram; `null` fades it out. */
  setRideHum(kind: RideHumKind | null, level = 1): void {
    this.rideKind = kind;
    this.rideLevel = clamp01(level);
    const graph = this.graph;
    if (!graph) return;
    if (kind === null) {
      this.rideHum?.set(null, 0);
      return;
    }
    this.rideHum ??= new RideHum(graph.context, graph.master);
    this.rideHum.set(kind, this.rideLevel);
  }

  /** A collision at `position` with `strength` 0–1. */
  crash(position: Vec3, strength: number): void {
    const graph = this.graph;
    if (!graph) return;
    const { pan, distance } = this.worldPan(position);
    graph.ambience.crash(
      graph.context.currentTime + 0.005,
      strength,
      pan,
      0.9 / (1 + distance / 15),
    );
  }

  /** A stylized gunshot at a world position, panned and attenuated from the listener. */
  gunshot(position: Vec3, kind: GunshotKind = "brisa"): void {
    const graph = this.graph;
    if (!graph) return;
    const { pan, distance } = this.worldPan(position);
    playGunshot(graph.context, graph.master, { kind, pan, distance, gain: 1 });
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
    this.inVehicle = state?.driverId === "player";
    this.applyRadioVolume();
  }

  /** Call once per frame after the simulation step. */
  update(deltaSeconds: number): void {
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
        brake: 0,
      },
      dt,
    );

    const position = this.inVehicle && vehicle ? vehicle.position : this.listener;
    const heading = this.inVehicle && vehicle ? vehicle.heading : this.listenerHeading;
    setListenerTransform(graph.context, position, heading);
    graph.engine.setPosition(vehicle?.position ?? position);
    graph.engine.update(now, this.telemetry);

    if (now - this.ambienceAt >= AMBIENCE_INTERVAL_SECONDS || now < this.ambienceAt) {
      this.ambienceAt = now;
      graph.ambience.update(now, {
        timeOfDay: this.clockState.timeOfDay,
        weather: this.clockState.weather,
        inVehicle: this.inVehicle,
        listener: position,
        district: listenerDistrict(position),
        speedMps: this.inVehicle ? Math.abs(speedMps) : 0,
        heading,
      });
      this.updateWeatherCue();
    }

    if (now - this.radioAt >= RADIO_INTERVAL_SECONDS || now < this.radioAt) {
      this.radioAt = now;
      graph.deck.update(now);
    }
  }

  private updateWeatherCue(): void {
    const weather = this.clockState.weather;
    const wet = precipitationOf(weather) >= 0.45;
    const key = wet ? "rain" : weather.kind === "rain" ? "cloudy" : weather.kind;
    const previous = this.weatherKey;
    this.weatherKey = key;
    if (previous === null || previous === key) return;
    if (key === "rain") {
      playCue((this.graph as AudioGraph).context, (this.graph as AudioGraph).master, "rain-start");
      if (previous === "clear") {
        playCue(
          (this.graph as AudioGraph).context,
          (this.graph as AudioGraph).master,
          "wind-gust",
          {
            gain: 0.6,
          },
        );
      }
    } else if (previous === "rain") {
      playCue((this.graph as AudioGraph).context, (this.graph as AudioGraph).master, "rain-stop");
    } else if (key === "fog" || key === "cloudy") {
      playCue((this.graph as AudioGraph).context, (this.graph as AudioGraph).master, "wind-gust", {
        gain: 0.7,
      });
    }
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
