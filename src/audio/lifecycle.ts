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
  addEventListener?(type: "statechange", listener: () => void): void;
  removeEventListener?(type: "statechange", listener: () => void): void;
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
  private transition: Promise<boolean> | null = null;
  private desired: "running" | "paused" | null = null;
  private explicitlyPaused = false;
  private errorValue: unknown = null;
  private readonly gestureHandler = () => {
    if (this.stateValue === "disposed") return;
    if (this.stateValue === "idle") {
      void this.unlock();
      return;
    }
    // iOS interrupts the context (phone call, Siri) and only a gesture can
    // bring it back; the same goes for a context the browser auto-suspended.
    if (this.contextValue && this.contextValue.state !== "running" && this.desired !== "paused") {
      const attempt = this.reconcile();
      void attempt.then((ok) => {
        // A failed automatic retry may still be settling when the gesture
        // arrives; try once more now that the transition queue is empty.
        if (
          !ok &&
          this.desired === "running" &&
          this.stateValue !== "running" &&
          this.contextValue?.state !== "running"
        ) {
          void this.reconcile();
        }
      });
    }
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

  private get isDisposed(): boolean {
    return this.stateValue === "disposed";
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

  private attachContext(context: AudioContextPort): void {
    context.addEventListener?.("statechange", this.handleStateChange);
  }

  private readonly handleStateChange = (): void => {
    const context = this.contextValue;
    if (!context) return;
    if (this.stateValue === "disposed" || this.stateValue === "idle") return;
    if (context.state === "running") {
      if (this.desired === "running" && this.stateValue === "paused" && !this.transition) {
        this.setState("running");
      }
      return;
    }
    if (this.desired === "paused" || this.explicitlyPaused) return;
    // Interrupted by the OS or suspended by the browser: remember that the user
    // still wants sound and try to resume, retrying on the next gesture if the
    // browser insists on one.
    if (this.stateValue === "running" || this.stateValue === "paused") {
      this.desired = "running";
      this.setState("paused");
      void this.reconcile();
    }
  };

  private reconcile(): Promise<boolean> {
    if (this.transition) return this.transition;
    this.transition = this.settle().finally(() => {
      this.transition = null;
    });
    return this.transition;
  }

  private async settle(): Promise<boolean> {
    const context = this.contextValue;
    if (!context || this.stateValue === "disposed" || this.stateValue === "idle") return false;
    for (let pass = 0; pass < 6; pass += 1) {
      if (this.isDisposed) return false;
      const wanted = this.desired;
      if (wanted === null) return this.stateValue === "running";
      if (wanted === "running") {
        if (context.state !== "running") {
          try {
            await context.resume();
          } catch (error) {
            this.errorValue = error;
            if (this.desired === "running") {
              this.setState(this.stateValue === "starting" ? "idle" : "paused");
              return false;
            }
            continue;
          }
        }
        if (this.isDisposed) return false;
        // pause() may have arrived while resume() was in flight.
        if (this.desired === "paused") continue;
        this.errorValue = null;
        this.setState("running");
        return true;
      }
      if (context.state === "running") {
        try {
          await context.suspend();
        } catch (error) {
          this.errorValue = error;
          return false;
        }
      }
      if (this.isDisposed) return false;
      // resume() may have arrived while suspend() was in flight.
      if (this.desired === "running") continue;
      this.setState("paused");
      return true;
    }
    return this.stateValue === "running";
  }

  /** Start audio from a user gesture. Safe to call repeatedly. */
  unlock(): Promise<boolean> {
    if (this.stateValue === "disposed") return Promise.resolve(false);
    if (this.stateValue === "running" && this.contextValue?.state === "running") {
      return Promise.resolve(true);
    }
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
        this.attachContext(context);
      }
      // unlock() is always a direct user gesture, so it lifts an earlier pause.
      this.explicitlyPaused = false;
      this.desired = "running";
      const ok = await this.reconcile();
      if (this.stateValue === "disposed") return false;
      if (!ok && this.stateValue === "starting") this.setState("idle");
      return this.stateValue === "running";
    } catch (error) {
      this.errorValue = error;
      if (this.stateValue !== "disposed") {
        this.setState(this.contextValue ? "paused" : "idle");
      }
      return false;
    }
  }

  /** Resume after an explicit pause. Never creates a context without a gesture. */
  resume(): Promise<boolean> {
    if (this.stateValue === "disposed" || !this.contextValue) return Promise.resolve(false);
    this.explicitlyPaused = false;
    this.desired = "running";
    if (this.stateValue === "starting" || this.stateValue === "idle") {
      if (this.startPromise) return this.startPromise;
      this.startPromise = this.start().finally(() => {
        this.startPromise = null;
      });
      return this.startPromise;
    }
    return this.reconcile();
  }

  async pause(): Promise<boolean> {
    if (this.stateValue === "disposed" || !this.contextValue) return false;
    if (this.stateValue !== "running" && this.stateValue !== "starting" && !this.transition) {
      return false;
    }
    this.explicitlyPaused = true;
    this.desired = "paused";
    const ok = await this.reconcile();
    return ok && this.stateValue === "paused";
  }

  async dispose(): Promise<void> {
    if (this.stateValue === "disposed") return;
    this.detachGesture();
    this.contextValue?.removeEventListener?.("statechange", this.handleStateChange);
    this.desired = null;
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
