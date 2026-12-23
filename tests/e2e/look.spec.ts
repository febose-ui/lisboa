import { test, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { bootGame, diagnostics, dismissOnboarding, watchErrors } from "./support/game";

async function walkBearing(page: Page) {
  const from = (await diagnostics(page)).position;
  await page.keyboard.down("KeyW");
  await expect
    .poll(
      async () => {
        const { x, z } = (await diagnostics(page)).position;
        return Math.hypot(x - from.x, z - from.z);
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(3);
  const to = (await diagnostics(page)).position;
  await page.keyboard.up("KeyW");
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

test("dragging the view turns the direction the player walks", async ({ page }) => {
  test.skip(
    !existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url)),
    "Requires local city tiles",
  );
  const errors = watchErrors(page);
  await bootGame(page, "/?world=lisbon&spot=plaza");
  await dismissOnboarding(page);
  const before = await walkBearing(page);
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(800, 300, { steps: 8 });
  await page.mouse.up();
  const turned = before - (await walkBearing(page));
  // 400 px at 0.0022 rad each.
  expect(turned).toBeGreaterThan(0.5);
  expect(turned).toBeLessThan(1.25);
  expect(errors).toEqual([]);
});
