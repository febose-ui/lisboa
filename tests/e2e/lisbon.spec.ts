import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";
test("opens the installed city, renders the crowd and swaps on-foot and driving HUDs", async ({
  page,
}) => {
  test.skip(
    !existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url)),
    "Requires local city tiles",
  );
  const errors = watchErrors(page);
  await bootGame(page, "/");
  await dismissOnboarding(page);
  const game = page.locator("#game");
  await expect(game).toHaveAttribute("data-world", "real");
  await expect(game).toHaveAttribute("data-pedestrians", /^[1-9]/);
  await expect(game).toHaveAttribute("data-buildings", /^[1-9]/);
  await page.keyboard.press("g");
  await expect(page.locator(".ball-status")).toContainText("Ready");
  await page.keyboard.press("e");
  await expect(page.locator("#speed")).toBeVisible();
  await expect(page.locator(".ball-status")).toHaveCount(0);
  await page.keyboard.press("e");
  await expect(page.locator("#speed")).toBeHidden();
  await expect(page.locator("#controls")).toContainText("G leash ball");
  expect(errors).toEqual([]);
});
