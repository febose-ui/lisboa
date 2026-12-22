import { expect, test } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";
test("plays leash ball, recalls and stows on entering the car", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page);
  const hud = page.locator("#controls");
  await expect(hud).toContainText("G leash ball");
  await page.keyboard.press("g");
  await expect(hud).toContainText("Ready");
  await page.keyboard.press("k");
  await expect(hud).toHaveText(/In flight|Taut/);
  await page.keyboard.press("r");
  await expect(hud).toContainText("Ready");
  await page.keyboard.press("e");
  await expect(hud).toContainText("E exit");
  await page.keyboard.press("e");
  await expect(hud).toContainText("G leash ball");
  expect(errors).toEqual([]);
});
