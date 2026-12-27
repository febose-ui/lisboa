import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { frames } from "./support/city";
import { openTitle, startGame, watchTownErrors } from "./support/town";

const position = (page: Page) => page.locator("#game").getAttribute("data-position");

test("photo mode freezes the game, zooms, saves a PNG and puts everything back", async ({
  page,
}) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await startGame(page);
  const game = page.locator("#game");
  const clock = page.locator("#time");
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="photo"]').click();
  await expect(game).toHaveAttribute("data-photo-mode", "true");
  const panel = page.locator(".photo-mode-panel");
  await expect(panel).toBeVisible();
  for (const hidden of ["#controls", ".mission-current", "#game-pause", "#character-switch"])
    await expect(page.locator(hidden)).toBeHidden();

  const time = await clock.textContent();
  const place = await position(page);
  await page.keyboard.down("KeyW");
  await frames(page, 8);
  await page.keyboard.up("KeyW");
  expect(await position(page)).toBe(place);
  expect(await clock.textContent()).toBe(time);

  const lens = panel.locator('[data-control="fov"]');
  const before = Number(await lens.inputValue());
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => Number(await lens.inputValue())).toBeLessThan(before);

  const canvas = page.locator("#game canvas").first();
  await panel.locator('[data-control="filter"]').selectOption({ index: 1 });
  await expect.poll(() => canvas.evaluate((node) => node.style.filter)).not.toBe("");
  await panel.locator('[data-control="weather"]').selectOption("rain");

  const saving = page.waitForEvent("download", { timeout: 60_000 });
  await panel.locator('[data-action="capture"]').click();
  const download = await saving;
  expect(download.suggestedFilename()).toMatch(/^lisboa-photo-.*\.png$/);
  const bytes = await readFile(await download.path());
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(bytes.readUInt32BE(16)).toBeGreaterThan(100);

  await page.keyboard.press("Escape");
  await expect(game).toHaveAttribute("data-photo-mode", "false");
  await expect(panel).toBeHidden();
  await expect(page.locator(".mission-current")).toBeVisible();
  expect(await canvas.evaluate((node) => node.style.filter)).toBe("");
  await page.keyboard.down("KeyW");
  await expect.poll(() => position(page), { timeout: 20_000 }).not.toBe(place);
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("opens from the ••• menu, hides its panel and closes", async ({ page }) => {
    await openTitle(page);
    await startGame(page);
    await page.locator("#touch-tools summary").tap();
    await page.locator('#touch-tools button[data-code="KeyO"]').tap();
    const panel = page.locator(".photo-mode-panel");
    await expect(panel).toBeVisible();
    await expect(page.locator("#touch-stick")).toBeVisible();
    await page.locator('#touch-actions button[data-code="KeyH"]').tap();
    await expect(panel).toBeHidden();
    await page.locator('#touch-actions button[data-code="KeyH"]').tap();
    await expect(panel).toBeVisible();
    await panel.locator('[data-action="exit"]').tap();
    await expect(page.locator("#game")).toHaveAttribute("data-photo-mode", "false");
  });
});
