import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

test("scene settings, focus and clean view work at desktop and phone sizes", async ({ page }) => {
  test.skip(
    !existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url)),
    "Requires local city tiles",
  );
  const errors = watchErrors(page);
  await bootGame(page, "/");
  await dismissOnboarding(page);
  const settings = page.locator("#settings summary");
  const weather = page.getByLabel("Weather");
  await settings.click();
  await weather.selectOption("rain");
  await page.keyboard.press("Escape");
  await expect(weather).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await settings.click();
  await expect(weather).toHaveValue("rain");
  await page.locator("#clean-view").click();
  await expect(settings).toBeHidden();
  await expect(page.locator("#controls")).toBeHidden();
  await expect(page.locator("#credits")).toBeVisible();
  await page.keyboard.press("F2");
  await expect(settings).toBeVisible();
  await expect(weather).toBeHidden();
  await page.keyboard.press("F2");
  await page.mouse.move(180, 400);
  await page.mouse.down();
  await page.mouse.move(260, 400);
  await page.mouse.up();
  await expect(settings).toBeHidden();
  await page.mouse.click(180, 400);
  await expect(settings).toBeVisible();
  expect(errors).toEqual([]);
});
