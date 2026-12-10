import { expect, test } from "@playwright/test";
import {
  bootGame,
  diagnostics,
  enterVehicle,
  exitVehicle,
  frameCount,
  perfSnapshot,
  planarDistance,
  startPerfOverlay,
  startRecorder,
  stopRecorder,
  watchErrors,
} from "./support/game";

/**
 * 60-second drive check.
 *
 * The scaffold has no map bounds, so the car is driven in a steady left-hand
 * circle (W + D) for 60 seconds: continuous throttle plus steering keeps the
 * path inside the 250 m synthetic tile while still proving sustained motion,
 * camera follow and a live render loop. Total path length is accumulated from
 * one-second samples so the tight circle is not aliased.
 */
test("drives the scaffold for 60 seconds, then exits cleanly", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await bootGame(page);
  await startPerfOverlay(page);

  const start = await diagnostics(page);
  await enterVehicle(page);
  await expect(page.locator("#controls")).toContainText("drive");

  await startRecorder(page, 250);
  const startedAt = Date.now();
  await page.keyboard.down("KeyW");
  await page.keyboard.down("KeyD");
  try {
    await page.waitForTimeout(60_000);
  } finally {
    await page.keyboard.up("KeyD");
    await page.keyboard.up("KeyW");
  }
  const elapsedMs = Date.now() - startedAt;
  const samples = await stopRecorder(page);

  let pathLength = 0;
  for (let index = 1; index < samples.length; index++) {
    pathLength += planarDistance(
      samples[index - 1]?.position ?? start.position,
      samples[index]?.position ?? start.position,
    );
  }
  const end = samples.at(-1) ?? start;
  let displacement = 0;
  for (const sample of samples) {
    displacement = Math.max(displacement, planarDistance(start.position, sample.position));
  }
  const perf = await perfSnapshot(page);

  test
    .info()
    .annotations.push(
      { type: "elapsed-ms", description: String(elapsedMs) },
      { type: "path-m", description: pathLength.toFixed(1) },
      { type: "max-displacement-m", description: displacement.toFixed(1) },
      { type: "frames", description: `${start.frame} -> ${end.frame}` },
      { type: "fps", description: String(perf.fps) },
      { type: "draw-calls", description: perf.drawCallsPerFrame.toFixed(1) },
      { type: "triangles", description: String(Math.round(perf.trianglesPerFrame)) },
    );

  expect(elapsedMs).toBeGreaterThanOrEqual(60_000);
  expect(samples.length).toBeGreaterThan(200);
  for (const sample of samples) expect(sample.mode).toBe("vehicle");
  expect(await frameCount(page)).toBeGreaterThan(start.frame + 60);
  expect(pathLength).toBeGreaterThan(300);
  expect(displacement).toBeGreaterThan(10);
  expect(perf.fps).toBeGreaterThan(0);
  expect(perf.drawCallsPerFrame).toBeGreaterThan(0);

  await page.keyboard.press("Space");
  await page.waitForTimeout(800);
  const parked = await diagnostics(page);
  expect(parked.mode).toBe("vehicle");
  await exitVehicle(page);
  const afterExit = await diagnostics(page);
  expect(afterExit.mode).toBe("on-foot");
  expect(planarDistance(afterExit.position, parked.position)).toBeLessThan(5);
  expect(errors, errors.join("\n")).toEqual([]);
});
