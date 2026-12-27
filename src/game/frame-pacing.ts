import type { FrameRateCap } from "./graphics-presets";

/** Preserve elapsed simulation time on skipped refreshes. Accumulate deadlines
 * rather than rounding to a divisor of the display refresh rate. The wrapper
 * is invoked on every display refresh, including refreshes it skips, so it can
 * infer the display cadence. When that cadence is not faster than the cap the
 * deadline test is disabled entirely; otherwise ordinary vsync jitter on a
 * 60 Hz screen can look "early" and halve a 60 fps cap. */
export function paceFrames(frame: (time: number) => void, limit: () => FrameRateCap) {
  let previous: FrameRateCap | undefined;
  let deadline = 0;
  let lastInvoke: number | undefined;
  let refreshMs = 0;
  return (time: number) => {
    const cap = limit();
    const interval = 1000 / cap;
    if (lastInvoke !== undefined) {
      const delta = time - lastInvoke;
      // Ignore suspensions and debugger pauses. They are not display cadence.
      if (delta > 0 && delta < 100) refreshMs = refreshMs ? refreshMs * 0.8 + delta * 0.2 : delta;
    }
    lastInvoke = time;
    if (previous !== cap || time - deadline >= interval) deadline = time;
    previous = cap;
    const displayNotFaster = refreshMs > interval * 0.9;
    // High-refresh screens still need the deadline. The small tolerance
    // absorbs timer rounding without admitting the intervening refresh.
    const tolerance = Math.min(2, interval * 0.125);
    if (!displayNotFaster && time + tolerance < deadline) return;
    deadline += interval;
    frame(time);
  };
}
