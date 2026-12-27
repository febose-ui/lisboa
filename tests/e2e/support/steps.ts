import type { Page } from "@playwright/test";

interface Steps {
  hold(): void;
  release(): void;
  draw(on: boolean): void;
  run(frames: number, done?: () => unknown): Promise<number>;
}
type StepsWindow = { __steps: Steps };
type StreamingWindow = {
  __lisboaQA?: { streaming?: Record<"inFlight" | "queued" | "pendingFrames", number> };
};

/**
 * Lets a spec advance the game one sixtieth of a second at a time, however slow
 * the renderer is. Call before navigation. Until `holdFrames` the page runs on
 * its own clock, so loading is unaffected.
 */
export async function installSteps(page: Page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draws = [
      "drawArrays",
      "drawElements",
      "drawArraysInstanced",
      "drawElementsInstanced",
      "drawRangeElements",
    ] as const;
    let drawing = true;
    for (const name of draws) {
      const original = gl[name] as (...args: unknown[]) => void;
      (gl as unknown as Record<string, unknown>)[name] = function (
        this: WebGL2RenderingContext,
        ...args: unknown[]
      ) {
        if (drawing) original.apply(this, args);
      };
    }
    const now = performance.now.bind(performance);
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    let queue = new Map<number, FrameRequestCallback>();
    let next = 1e9;
    let clock: number | undefined;
    let offset = 0;
    performance.now = () => clock ?? now() + offset;
    window.requestAnimationFrame = (callback) => {
      if (clock === undefined) return request((time) => callback(time + offset));
      queue.set(++next, callback);
      return next;
    };
    window.cancelAnimationFrame = (id) => {
      if (!queue.delete(id)) cancel(id);
    };
    const loading = () => {
      const { streaming } = (window as unknown as StreamingWindow).__lisboaQA ?? {};
      return streaming && streaming.inFlight + streaming.queued + streaming.pendingFrames > 0;
    };
    (window as unknown as StepsWindow).__steps = {
      hold() {
        clock ??= now() + offset;
      },
      release() {
        if (clock === undefined) return;
        offset = clock - now();
        clock = undefined;
        const waiting = queue;
        queue = new Map();
        for (const callback of waiting.values()) window.requestAnimationFrame(callback);
      },
      draw(on) {
        drawing = on;
      },
      async run(frames, done) {
        const channel = new MessageChannel();
        for (let frame = 0; frame < frames; frame++) {
          if (done?.()) return frame;
          const started = now();
          clock = (clock ?? now() + offset) + 1000 / 60;
          const due = queue;
          queue = new Map();
          for (const callback of due.values()) callback(clock);
          // Let input events, streamed tiles and promises in between frames.
          await new Promise((resolve) => {
            channel.port1.onmessage = resolve;
            channel.port2.postMessage(null);
          });
          // Tiles load in real time, so never outrun them faster than a player would.
          while (loading() && now() - started < 1000 / 60)
            await new Promise((resolve) => setTimeout(resolve, 2));
        }
        return done && !done() ? -1 : frames;
      },
    };
  });
}

/** Stops the page's own clock. The game now moves only through `step`. */
export async function holdFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const { __steps } = window as unknown as StepsWindow;
        __steps.hold();
        __steps.draw(false);
        // The callback the browser already holds moves to the queue once it has run.
        setTimeout(resolve, 100);
      }),
  );
}

/** Returns the page to its own clock, drawing again. */
export async function releaseFrames(page: Page) {
  await page.evaluate(() => {
    const { __steps } = window as unknown as StepsWindow;
    __steps.draw(true);
    __steps.release();
  });
}

/** Runs `seconds` of game time, drawing nothing. */
export async function step(page: Page, seconds: number) {
  await page.evaluate(
    (frames) => (window as unknown as StepsWindow).__steps.run(frames),
    Math.round(seconds * 60),
  );
}

/** Travel waits on frames while the browser fetches the next streets. */
export async function during<T>(page: Page, job: Promise<T>, limit = 60) {
  let settled = false;
  const finish = () => (settled = true);
  void job.then(finish, finish);
  for (let waited = 0; !settled && waited < limit; waited += 0.5) await step(page, 0.5);
  if (!settled) throw new Error(`Travel did not finish within ${limit} s of game time`);
  return job;
}

/** Game seconds until `done` holds in the page, or an error once `limit` have passed. */
export async function stepUntil(page: Page, done: string, limit: number): Promise<number> {
  const frames = await page.evaluate(
    ([source, count]) =>
      (window as unknown as StepsWindow).__steps.run(
        count,
        new Function(`return ${source}`) as () => unknown,
      ),
    [done, Math.round(limit * 60)] as const,
  );
  if (frames < 0) throw new Error(`Not within ${limit} s of game time: ${done}`);
  return frames / 60;
}
