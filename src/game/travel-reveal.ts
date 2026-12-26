import type { StreamingChunkStreamer } from "../world/streaming/streamer";
import "./travel-reveal.css";
import type { GameRuntime } from "./runtime";

/** Count only new submitted game frames. A paused game can still receive RAFs. */
export function revealTracker(targetMs: number) {
  let previous: string | undefined;
  let previousTime = 0;
  let settled = 0;
  return (frame: string | undefined, now: number, ready: boolean) => {
    if (!ready) settled = 0;
    if (!frame || frame === previous) return false;
    const delta = now - previousTime;
    settled = previous && ready && delta > 0 && delta <= targetMs ? settled + 1 : 0;
    previous = frame;
    previousTime = now;
    return settled >= 3;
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
  return { ...state, pendingFrames, queued: state.queued + pendingFrames };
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
      // A paused or suspended renderer must not strand the player behind a veil.
      const ready = await new Promise<boolean>((resolve) => {
        let handle = 0;
        const timeout = window.setTimeout(() => {
          cancelAnimationFrame(handle);
          resolve(false);
        }, 3000);
        const tick = (now: number) => {
          const state = streamingProgress(runtime);
          if (stable(game.dataset.frame, now, !state.inFlight && !state.queued)) {
            window.clearTimeout(timeout);
            resolve(true);
          } else handle = requestAnimationFrame(tick);
        };
        handle = requestAnimationFrame(tick);
      });
      play.revealing = false;
      game.dataset.travelReveal = ready ? "stable" : "timeout";
      veil.classList.add("arrived");
      window.setTimeout(() => veil.remove(), 220);
    },
  };
}
