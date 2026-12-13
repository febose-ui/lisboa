import type { FrameRateCap } from "./graphics-presets";

/** Preserve elapsed simulation time on skipped refreshes. Accumulate deadlines
 * rather than rounding to a divisor of the display refresh rate. */
export function paceFrames(frame: (time: number) => void, limit: () => FrameRateCap) {
  let previous: FrameRateCap | undefined;
  let deadline = 0;
  return (time: number) => {
    const cap = limit();
    const interval = 1000 / cap;
    if (previous !== cap || time - deadline >= interval) deadline = time;
    previous = cap;
    // The animation timestamp may be rounded by the browser.
    if (time + 0.5 < deadline) return;
    deadline += interval;
    frame(time);
  };
}
