import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { bootGame, dismissOnboarding, settleAttribute, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("walks with the stick, stops on release and taps into the car", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    const position = async () =>
      ((await game.getAttribute("data-position")) ?? "").split(",").map(Number);
    const enter = page.locator('#controls [data-key="E"]');
    await expect(enter).toBeVisible();
    await expect(page.locator('#controls [data-key="WASD"]')).toBeHidden();

    const box = (await page.locator("#touch-stick").boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", points: object[]) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: points as never });
    const start = await position();
    await send("touchStart", [{ x, y }]);
    await send("touchMove", [{ x, y: y - 40 }]);
    await expect
      .poll(
        async () => {
          const now = await position();
          return Math.hypot(now[0]! - start[0]!, now[1]! - start[1]!);
        },
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0.8);
    await send("touchEnd", []);
    await settleAttribute(page, "position");
    const stopped = await position();
    await settleAttribute(page, "position");
    expect(await position()).toEqual(stopped);

    await enter.tap();
    await expect(game).toHaveAttribute("data-mode", "vehicle");
    expect(errors).toEqual([]);
  });
});

test("a mission shows its brief, closes the panel and names the objective", async ({ page }) => {
  test.skip(!hasCity, "Requires local city tiles");
  const errors = watchErrors(page);
  await bootGame(page, "/?world=lisbon&spot=plaza");
  await dismissOnboarding(page);
  await page.locator("#mission-panel summary").click();
  await expect(page.locator("#mission-brief")).toContainText("€14");
  await page.locator("#mission-list").selectOption("photo-tour-belem");
  await expect(page.locator("#mission-brief")).toContainText("Belém Tower");
  await page.locator("#mission-start").click();
  await expect(page.locator("#mission-start")).toBeHidden();
  await expect(page.locator("#objective")).toContainText("Photograph Belém Tower");
  await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "active");
  expect(errors).toEqual([]);
});
