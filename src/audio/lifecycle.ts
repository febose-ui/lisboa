/**
 * Gesture gate and lifecycle for the audio system.
 *
 * Browsers only allow an AudioContext to start inside a user gesture, so the
 * context is created lazily on the first pointer/key event. Everything here is
 * deliberately free of real Web Audio types so it can be unit-tested with a
 * fake context port.
 */
export type AudioLifecycleState = "idle" | "starting" | "running" | "paused" | "disposed";

export interface AudioContextPort {
  readonly state: string;
  readonly currentTime: number;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
}

export type AudioLifecycleListener = (
  state: AudioLifecycleState,
  context: AudioContextPort | null,
) => void;

export interface AudioLifecycleOptions {
  createContext: () => AudioContextPort;
  /** Defaults to `window` when present. Pass null to disable automatic gestures. */
  gestureTarget?: EventTarget | null;
  /** Defaults to true; when false `unlock()` must be called by the host. */
  autoUnlock?: boolean;
  gestureEvents?: readonly string[];
}

const DEFAULT_GESTURES = ["pointerdown", "keydown", "touchstart"] as const;

export class AudioLifecycle {
  private readonly createContext: () => AudioContextPort;
  private readonly gestureTarget: EventTarget | null;
  private readonly gestureEvents: readonly string[];
  private readonly listeners = new Set<AudioLifecycleListener>();
  private contextValue: AudioContextPort | null = null;
  private stateValue: AudioLifecycleState = "idle";
  private startPromise: Promise<boolean> | null = null;
  private resumePromise: Promise<boolean> | null = null;
  private errorValue: unknown = null;
  private readonly gestureHandler = () => {
    if (this.stateValue === "idle") void this.unlock();
  };

  constructor(options: AudioLifecycleOptions) {
    this.createContext = options.createContext;
    this.gestureEvents = options.gestureEvents ?? DEFAULT_GESTURES;
    this.gestureTarget =
      options.gestureTarget === undefined
        ? typeof window === "undefined"
          ? null
          : window
        : options.gestureTarget;
    if (options.autoUnlock !== false && this.gestureTarget) {
      for (const event of this.gestureEvents) {
        this.gestureTarget.addEventListener(event, this.gestureHandler, true);
      }
    }
  }

  get state(): AudioLifecycleState {
    return this.stateValue;
  }

  get context(): AudioContextPort | null {
    return this.contextValue;
  }

  get error(): unknown {
    return this.errorValue;
  }

  get locked(): boolean {
    return this.stateValue === "idle";
  }

  onChange(listener: AudioLifecycleListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(state: AudioLifecycleState): void {
    if (this.stateValue === state) return;
    this.stateValue = state;
    for (const listener of this.listeners) listener(state, this.contextValue);
  }

  private detachGesture(): void {
    if (!this.gestureTarget) return;
    for (const event of this.gestureEvents) {
      this.gestureTarget.removeEventListener(event, this.gestureHandler, true);
    }
  }

  /** Start audio from a user gesture. Safe to call repeatedly. */
  unlock(): Promise<boolean> {
    if (this.stateValue === "disposed") return Promise.resolve(false);
    if (this.stateValue === "running") return Promise.resolve(true);
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.start().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async start(): Promise<boolean> {
    this.setState("starting");
    try {
      let context = this.contextValue;
      if (!context) {
        context = this.createContext();
        this.contextValue = context;
      }
      if (context.state === "suspended") await context.resume();
      if (this.stateValue === "disposed") return false;
      this.errorValue = null;
      this.setState("running");
      this.detachGesture();
      return true;
    } catch (error) {
      this.errorValue = error;
      this.setState("idle");
      return false;
    }
  }

  /** Resume after an explicit pause. Never creates a context without a gesture. */
  resume(): Promise<boolean> {
    if (this.stateValue === "disposed" || !this.contextValue) return Promise.resolve(false);
    if (this.stateValue === "running") return Promise.resolve(true);
    if (this.resumePromise) return this.resumePromise;
    this.resumePromise = this.resumeContext().finally(() => {
      this.resumePromise = null;
    });
    return this.resumePromise;
  }

  private async resumeContext(): Promise<boolean> {
    this.setState("starting");
    try {
      await this.contextValue?.resume();
      if (this.stateValue === "disposed") return false;
      this.setState("running");
      return true;
    } catch (error) {
      this.errorValue = error;
      this.setState("paused");
      return false;
    }
  }

  async pause(): Promise<boolean> {
    if (this.stateValue !== "running" || !this.contextValue) return false;
    try {
      await this.contextValue.suspend();
      this.setState("paused");
      return true;
    } catch (error) {
      this.errorValue = error;
      return false;
    }
  }

  async dispose(): Promise<void> {
    if (this.stateValue === "disposed") return;
    this.detachGesture();
    this.setState("disposed");
    this.listeners.clear();
    try {
      await this.contextValue?.close();
    } catch (error) {
      this.errorValue = error;
    } finally {
      this.contextValue = null;
    }
  }
}
