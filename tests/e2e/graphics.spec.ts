import { expect, test } from "@playwright/test";
import { bootGame, frameCount, watchErrors } from "./support/game";

test("live graphics switches survive a round trip through every preset", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page, "/?world=lisbon&qa=1&gfx=low&traffic=0");
  const game = page.locator("#game");
  const canvas = await game.locator("canvas[aria-label='Lisbon in 3D']").elementHandle();
  for (const preset of ["medium", "high", "ultra", "low", "high"]) {
    await page.keyboard.press("Escape");
    await expect(game).toHaveAttribute("data-screen", "pause");
    await page.locator('[data-action="settings"]:visible').click();
    await page.locator('select[name="quality"]').selectOption(preset);
    await expect(page.locator('select[name="quality"]')).toHaveValue(preset);
    await page.keyboard.press("Escape");
    await expect(game).toHaveAttribute("data-screen", "pause");
    await page.locator('[data-action="resume"]:visible').click();
    await expect(game).toHaveAttribute("data-graphics", preset);
    const frame = await frameCount(page);
    await expect.poll(() => frameCount(page), { timeout: 30000 }).toBeGreaterThan(frame + 4);
    expect(await canvas.evaluate((node) => node.isConnected)).toBe(true);
    expect(errors).toEqual([]);
  }
});

test("photo mode locks exposure, adjusts the lens and returns to a live game", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page, "/?world=lisbon&qa=1&gfx=low&traffic=0");
  const game = page.locator("#game");
  await page.keyboard.press("KeyO");
  await expect(game).toHaveAttribute("data-photo-mode", "true");
  const panel = page.locator(".photo-mode-panel");
  await expect(panel).toBeVisible();
  const lock = panel.locator('[data-control="exposureLock"]');
  await lock.check();
  await expect(lock).toBeChecked();
  const fov = panel.locator('[data-control="fov"]');
  await fov.press("Home");
  await expect(fov).toHaveValue("28");
  await panel.locator('[data-control="weather"]').selectOption("rain");
  await panel.locator('[data-control="aperture"]').press("End");
  await expect(panel.locator('[data-control="aperture"]')).toHaveValue("1");
  await panel.locator('[data-action="exit"]').click();
  await expect(game).toHaveAttribute("data-photo-mode", "false");
  await expect(panel).toBeHidden();
  const frame = await frameCount(page);
  await expect.poll(() => frameCount(page)).toBeGreaterThan(frame + 2);
  expect(errors).toEqual([]);
});
