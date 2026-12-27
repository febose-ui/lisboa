import type { StreamingChunkStreamer } from "../world/streaming/streamer";
import "./travel-reveal.css";
import type { GameRuntime } from "./runtime";

/** Intervals between newly submitted frames while nothing is loading. A paused
 * game can still receive RAFs, so repeated frame numbers are not counted. */
function frameIntervals(length: number) {
  let previous: string | undefined;
  let previousTime = 0;
  const intervals: number[] = [];
  return (frame: string | undefined, now: number, ready: boolean) => {
    if (!ready) intervals.length = 0;
    if (!frame || frame === previous) return undefined;
    const delta = now - previousTime;
    if (previous && ready && delta > 0) intervals.push(delta);
    else intervals.length = 0;
    if (intervals.length > length) intervals.shift();
    previous = frame;
    previousTime = now;
    return intervals;
  };
}

/**
 * True once three intervals in a row hold the target rate. Some browsers round
 * their frame clock to whole milliseconds, so 60 Hz arrives as 16, 17, 17. A
 * whole interval may run a millisecond over if the three together keep the rate.
 */
export function revealTracker(targetMs: number) {
  const sample = frameIntervals(3);
  return (frame: string | undefined, now: number, ready: boolean) => {
    const intervals = sample(frame, now, ready);
    return (
      intervals?.length === 3 &&
      intervals.every((delta) => delta <= targetMs + (Number.isInteger(delta) ? 1 : 0)) &&
      intervals[0]! + intervals[1]! + intervals[2]! <= targetMs * 3
    );
  };
}

/**
 * True once a machine that cannot hold the target rate has stopped stalling: it
 * would show the same frames after the full timeout as it does now.
 */
export function steadyTracker(minimumMs = 600) {
  const sample = frameIntervals(6);
  let since: number | undefined;
  return (frame: string | undefined, now: number, ready: boolean) => {
    if (!ready) since = undefined;
    else since ??= now;
    const intervals = sample(frame, now, ready);
    if (intervals?.length !== 6 || since === undefined || now - since < minimumMs) return false;
    const mean = intervals.reduce((sum, delta) => sum + delta, 0) / 6;
    return intervals.every((delta) => delta <= mean * 1.5);
  };
}

export function streamingProgress({
  streamer,
  landmarks,
}: Pick<GameRuntime, "streamer" | "landmarks">) {
  const state = (streamer as Partial<StreamingChunkStreamer>).diagnostics ?? {
    inFlight: 0,
    queued: 0,
    loaded: streamer.loaded.size,
  };
  const pendingFrames = landmarks?.pendingFrames ?? 0;
  const awaiting = landmarks?.awaitingSculpts ?? 0;
  return { ...state, pendingFrames, queued: state.queued + pendingFrames + awaiting };
}

export function holdTravelFrame({ play, landmarks }: Pick<GameRuntime, "play" | "landmarks">) {
  if (!play.travelling) return false;
  if (!play.revealing) return true;
  if (!landmarks?.pendingFrames) return false;
  landmarks.update(play.lastStreamFocus, 0);
  return true;
}

/** Cover chunk replacement, then allow the new camera to exercise actual
 * shader variants and texture uploads before fading back to the world. */
export function coverTravel(runtime: GameRuntime) {
  const { game, crowd, play } = runtime;
  const veil = document.createElement("div");
  veil.className = "travel-veil";
  veil.setAttribute("aria-hidden", "true");
  game.append(veil);
  delete game.dataset.travelReveal;
  return {
    cancel() {
      play.revealing = false;
      veil.remove();
    },
    async reveal() {
      crowd?.refreshAtLanding();
      play.revealing = true;
      const targetMs = game.dataset.frameCap === "30" ? 33.6 : 16.8;
      const stable = revealTracker(targetMs);
      const steady = steadyTracker();
      // A paused or suspended renderer must not strand the player behind a veil.
      const result = await new Promise<"stable" | "steady" | "timeout">((resolve) => {
        let handle = 0;
        const timeout = window.setTimeout(() => {
          cancelAnimationFrame(handle);
          resolve("timeout");
        }, 3000);
        const tick = (now: number) => {
          const state = streamingProgress(runtime);
          const ready = !state.inFlight && !state.queued;
          const paced = steady(game.dataset.frame, now, ready);
          const settled = stable(game.dataset.frame, now, ready) ? "stable" : paced && "steady";
          if (settled) {
            window.clearTimeout(timeout);
            resolve(settled);
          } else handle = requestAnimationFrame(tick);
        };
        handle = requestAnimationFrame(tick);
      });
      play.revealing = false;
      game.dataset.travelReveal = result;
      veil.classList.add("arrived");
      window.setTimeout(() => veil.remove(), 220);
    },
  };
}
