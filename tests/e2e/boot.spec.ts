import { expect, test } from "@playwright/test";
import {
  bootGame,
  diagnostics,
  frameCount,
  perfSnapshot,
  startPerfOverlay,
  watchErrors,
} from "./support/game";

test.describe("boot", () => {
  test("boots the scaffold, renders, and exposes the documented diagnostics", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page);

    const initial = await diagnostics(page);
    expect(initial.state).toBe("ready");
    expect(initial.mode).toBe("on-foot");
    expect(initial.frame).toBeGreaterThanOrEqual(5);
    expect(initial.rawPosition).toMatch(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);

    await expect(page.locator("#loading")).toBeHidden();
    await expect(page.locator("#game canvas")).toHaveCount(1);
    const canvas = await page.locator("#game canvas").boundingBox();
    expect(canvas?.width ?? 0).toBeGreaterThan(100);
    expect(canvas?.height ?? 0).toBeGreaterThan(100);

    const clock = await page.locator("#time").textContent();
    expect(clock).toMatch(/^\d{2}:\d{2}$/);

    const before = await frameCount(page);
    await page.waitForFunction(
      (frame) => Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0) > frame,
      before,
      { timeout: 15_000 },
    );
    const after = await frameCount(page);
    expect(after).toBeGreaterThan(before);

    await startPerfOverlay(page);
    const perf = await perfSnapshot(page);
    test
      .info()
      .annotations.push(
        { type: "renderer", description: perf.renderer ?? "unreported" },
        { type: "software-rendering", description: String(perf.softwareRendering) },
        { type: "fps", description: String(perf.fps) },
        { type: "draw-calls", description: perf.drawCallsPerFrame.toFixed(1) },
        { type: "triangles", description: String(Math.round(perf.trianglesPerFrame)) },
      );

    expect(perf.fps).toBeGreaterThan(0);
    expect(perf.drawCallsPerFrame).toBeGreaterThan(0);
    expect(perf.trianglesPerFrame).toBeGreaterThan(0);
    expect(perf.context).toBe("scaffold-fixture");
    expect(perf.hardwareComparable).toBe(!perf.softwareRendering);

    const overlay = page.locator("#lisboa-perf-overlay");
    await expect(overlay).toBeVisible();
    await expect(overlay).toContainText("SYNTHETIC FIXTURE");
    if (perf.softwareRendering) {
      await expect(overlay).toContainText("SOFTWARE RASTER");
    }

    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("keeps the documented frame counter monotonic while idle", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page);
    const stamps: number[] = [];
    for (let index = 0; index < 6; index++) {
      stamps.push(await frameCount(page));
      if (index === 0) {
        await page.waitForFunction(
          (frame) =>
            Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0) > frame,
          stamps[0] ?? 0,
          { timeout: 15_000 },
        );
      } else await page.waitForTimeout(500);
    }
    for (let index = 1; index < stamps.length; index++) {
      expect(stamps[index]).toBeGreaterThanOrEqual(stamps[index - 1] ?? 0);
    }
    expect(stamps.at(-1) ?? 0).toBeGreaterThan(stamps[0] ?? 0);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test("can retry startup after the physics module fails to load", async ({ page }) => {
  await page.route("**/rapier3d/rapier.js*", (route) => route.abort("internetdisconnected"), {
    times: 1,
  });
  await page.goto("/?world=fixture");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#game")).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
  await expect(page.locator("#loading")).toBeHidden();
});
