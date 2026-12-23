import { expect, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

export const OVERLAY_PATH = fileURLToPath(
  new URL("../../../tools/perf/overlay.js", import.meta.url),
);

export interface Diagnostics {
  readonly state: string | null;
  readonly frame: number;
  readonly mode: string | null;
  readonly position: { readonly x: number; readonly z: number };
  readonly rawPosition: string | null;
}

export interface PositionSample {
  readonly atMs: number;
  readonly frame: number;
  readonly position: { readonly x: number; readonly z: number };
}

/** Attach console/page error capture before navigation. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

/** Navigate and wait until the game reports ready and has rendered frames. */
export async function bootGame(page: Page, path = "/?world=fixture"): Promise<void> {
  await page.goto(path);
  const game = page.locator("#game");
  // Full Lisbon boots on a loaded software renderer can take well over 30 s.
  await expect(game).toHaveAttribute("data-state", "ready", { timeout: 90_000 });
  await page.waitForFunction(
    () => Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0) >= 5,
    undefined,
    { timeout: 60_000 },
  );
}

/** Dismiss the first-run onboarding card if it is showing. */
export async function dismissOnboarding(page: Page): Promise<void> {
  const onboarding = page.locator(".onboarding");
  await onboarding.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
  if (!(await onboarding.isVisible().catch(() => false))) return;
  const dismiss = page.locator('.onboarding [data-action="dismiss"]');
  if (await dismiss.isVisible().catch(() => false)) await dismiss.click();
  else await page.keyboard.press("Escape");
  await expect(onboarding).toBeHidden({ timeout: 30_000 });
}

export async function diagnostics(page: Page): Promise<Diagnostics> {
  return page.evaluate(() => {
    const game = document.querySelector<HTMLElement>("#game");
    const raw = game?.dataset.position ?? null;
    const [x, z] = (raw ?? "").split(",").map(Number);
    return {
      state: game?.dataset.state ?? null,
      frame: Number(game?.dataset.frame ?? 0),
      mode: game?.dataset.mode ?? null,
      position: { x: x ?? 0, z: z ?? 0 },
      rawPosition: raw,
    };
  });
}

/**
 * Wait until an attribute of `#game` has kept the same value for a few frames
 * and a short wall-clock window. Slow software frames and throttled readouts
 * (position 10 Hz, character states 4 Hz) otherwise yield stale snapshots.
 */
export async function settleAttribute(
  page: Page,
  attribute: string,
  { frames = 3, ms = 600 }: { frames?: number; ms?: number } = {},
): Promise<void> {
  await page.evaluate(() => {
    delete (window as unknown as { __qaSettle?: unknown }).__qaSettle;
  });
  await page.waitForFunction(
    ({ name, minFrames, stableMs }) => {
      const data = document.querySelector<HTMLElement>("#game")?.dataset;
      if (!data) return false;
      const value = data[name];
      const frame = Number(data.frame ?? 0);
      const now = performance.now();
      const holder = window as unknown as {
        __qaSettle?: { value: string | undefined; frame: number; at: number };
      };
      if (!holder.__qaSettle || holder.__qaSettle.value !== value) {
        holder.__qaSettle = { value, frame, at: now };
        return false;
      }
      return frame - holder.__qaSettle.frame >= minFrames && now - holder.__qaSettle.at >= stableMs;
    },
    { name: attribute, minFrames: frames, stableMs: ms },
    { timeout: 30_000 },
  );
}

export async function frameCount(page: Page): Promise<number> {
  return page.evaluate(() =>
    Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0),
  );
}

export async function holdKeys(
  page: Page,
  keys: readonly string[],
  durationMs: number,
): Promise<void> {
  for (const key of keys) await page.keyboard.down(key);
  try {
    await page.waitForTimeout(durationMs);
  } finally {
    for (const key of [...keys].reverse()) await page.keyboard.up(key);
  }
}

export async function enterVehicle(page: Page): Promise<void> {
  await page.keyboard.press("KeyE");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "vehicle", { timeout: 20_000 });
}

export async function exitVehicle(page: Page): Promise<void> {
  await page.keyboard.press("KeyE");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot", { timeout: 20_000 });
}

/** Install the W15 overlay after boot, then start sampling. */
export async function startPerfOverlay(page: Page): Promise<void> {
  await page.addScriptTag({ path: OVERLAY_PATH });
  await expect
    .poll(() => page.evaluate(() => typeof window.LisboaPerf?.start === "function"))
    .toBe(true);
  await page.evaluate(() => {
    window.LisboaPerf.start();
  });
  await page.waitForTimeout(1500);
}

export async function perfSnapshot(
  page: Page,
): Promise<import("../../../tools/perf/overlay").LisboaPerfSnapshot> {
  return page.evaluate(() => window.LisboaPerf.snapshot());
}

export function planarDistance(
  first: { readonly x: number; readonly z: number },
  second: { readonly x: number; readonly z: number },
): number {
  return Math.hypot(first.x - second.x, first.z - second.z);
}

export interface RecordedSample {
  readonly atMs: number;
  readonly frame: number;
  readonly mode: string | null;
  readonly position: { readonly x: number; readonly z: number };
}

/**
 * Sample `#game` diagnostics in the page on a timer. Pulling one array at the
 * end keeps long-running checks free of per-sample RPC overhead, so a
 * 60-second drive is actually driven for 60 seconds.
 */
export async function startRecorder(page: Page, intervalMs = 250): Promise<void> {
  await page.evaluate((interval) => {
    const holder = window as unknown as {
      __qaRecorder?: { samples: unknown[]; stop: () => void };
    };
    const samples: unknown[] = [];
    const id = window.setInterval(() => {
      const game = document.querySelector<HTMLElement>("#game");
      const [x, z] = (game?.dataset.position ?? "0,0").split(",").map(Number);
      samples.push({
        atMs: performance.now(),
        frame: Number(game?.dataset.frame ?? 0),
        mode: game?.dataset.mode ?? null,
        position: { x: x ?? 0, z: z ?? 0 },
      });
    }, interval);
    holder.__qaRecorder = {
      samples,
      stop: () => window.clearInterval(id),
    };
  }, intervalMs);
}

export async function stopRecorder(page: Page): Promise<RecordedSample[]> {
  return page.evaluate(() => {
    const holder = window as unknown as {
      __qaRecorder?: { samples: RecordedSample[]; stop: () => void };
    };
    if (!holder.__qaRecorder) return [];
    holder.__qaRecorder.stop();
    return holder.__qaRecorder.samples;
  });
}
