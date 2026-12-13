/** Keep tile attachment tasks apart once a live scene starts drawing. */
export function createFrameInstallation(budget: () => number) {
  let deadline = 0;
  let enabled = false;
  let previous = Promise.resolve();
  return {
    enable() {
      enabled = true;
    },
    wait(signal: AbortSignal) {
      if (!enabled) return;
      const slot = previous.then(() => {
        // Waiters resume in order. Each installation runs synchronously
        // before the next waiter judges the remaining time. One large tile
        // can exceed the slice, but no second tile then starts in that slice.
        if (signal.aborted || document.hidden || performance.now() < deadline) return;
        return new Promise<void>((resolve) => {
          let afterFrame: ReturnType<typeof setTimeout> | undefined;
          const frame = requestAnimationFrame(() => {
            afterFrame = setTimeout(finish, 0);
          });
          const timeout = setTimeout(finish, 48);
          function finish() {
            cancelAnimationFrame(frame);
            clearTimeout(timeout);
            clearTimeout(afterFrame);
            signal.removeEventListener("abort", finish);
            if (!signal.aborted) deadline = performance.now() + budget();
            resolve();
          }
          signal.addEventListener("abort", finish, { once: true });
        });
      });
      previous = slot;
      return slot;
    },
  };
}
