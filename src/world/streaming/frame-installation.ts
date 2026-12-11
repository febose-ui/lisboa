/** Keep tile attachment tasks apart once a live scene starts drawing. */
export function createFrameInstallation() {
  let enabled = false;
  let previous = Promise.resolve();
  return {
    enable() {
      enabled = true;
    },
    wait(signal: AbortSignal) {
      if (!enabled) return;
      const slot = previous.then(() => {
        if (signal.aborted || document.hidden) return;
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
