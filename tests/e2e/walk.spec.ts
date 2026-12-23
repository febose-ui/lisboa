import { expect, test } from "@playwright/test";
import {
  bootGame,
  diagnostics,
  perfSnapshot,
  planarDistance,
  settleAttribute,
  startPerfOverlay,
  watchErrors,
} from "./support/game";

/**
 * 60-second walk check.
 *
 * Six cycles of "walk 7 s, stand still 3 s" exercise both the moving and idle
 * paths. The player faces +X on the scaffold, so net progress is measured on X;
 * idle drift must stay near zero. This is a liveness and determinism check on
 * the synthetic fixture, not a navigation test.
 */
test("walks the scaffold for 60 seconds with stable frames and no errors", async ({ page }) => {
  test.setTimeout(360_000);
  const errors = watchErrors(page);
  await bootGame(page);
  await startPerfOverlay(page);

  const startedAt = Date.now();
  const start = await diagnostics(page);
  expect(start.mode).toBe("on-foot");
  const samples = [start];

  for (let cycle = 0; cycle < 6; cycle++) {
    const cycleStart = (await diagnostics(page)).position;
    await page.evaluate(() => {
      (window as unknown as { __walkCycle: number }).__walkCycle = performance.now();
    });
    await page.keyboard.down("KeyW");
    await page.waitForFunction(
      ({ x, z }) => {
        const raw = document.querySelector<HTMLElement>("#game")?.dataset.position ?? "";
        const [px, pz] = raw.split(",").map(Number);
        const cycle = (window as unknown as { __walkCycle: number }).__walkCycle;
        return (
          performance.now() - cycle >= 7000 && Math.hypot((px ?? 0) - x, (pz ?? 0) - z) >= 10.5
        );
      },
      cycleStart,
      { timeout: 120_000 },
    );
    await page.keyboard.up("KeyW");
    await settleAttribute(page, "position");
    const idleStart = await diagnostics(page);
    await page.waitForTimeout(3000);
    const idleEnd = await diagnostics(page);
    expect(idleEnd.mode).toBe("on-foot");
    expect(planarDistance(idleStart.position, idleEnd.position)).toBeLessThanOrEqual(0.05 + 1e-6);
    samples.push(idleEnd);
  }

  const elapsedMs = Date.now() - startedAt;
  const end = samples.at(-1) ?? start;
  const netX = end.position.x - start.position.x;
  const netZ = Math.abs(end.position.z - start.position.z);
  const perf = await perfSnapshot(page);

  test
    .info()
    .annotations.push(
      { type: "elapsed-ms", description: String(elapsedMs) },
      { type: "net-x-m", description: netX.toFixed(1) },
      { type: "net-z-m", description: netZ.toFixed(2) },
      { type: "frames", description: `${start.frame} -> ${end.frame}` },
      { type: "fps", description: String(perf.fps) },
    );

  expect(elapsedMs).toBeGreaterThanOrEqual(60_000);
  expect(end.frame - start.frame).toBeGreaterThan(60);
  expect(netX).toBeGreaterThan(60);
  expect(netZ).toBeLessThan(1.5);
  expect(perf.fps).toBeGreaterThan(0);
  expect(perf.drawCallsPerFrame).toBeGreaterThan(0);
  expect(errors, errors.join("\n")).toEqual([]);
});
