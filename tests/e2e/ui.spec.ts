import { expect, test } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";

test.describe("UI polish", () => {
  test("first-run onboarding explains the game, dismisses on input and is remembered", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    const onboarding = page.locator(".onboarding");
    await expect(onboarding).toBeVisible();
    for (const topic of ["Walk", "Drive", "Missions", "Map and travel", "Radio", "Leash ball"]) {
      await expect(onboarding).toContainText(topic);
    }
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(onboarding).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("lisboa:onboarding"))).toBe("dismissed");

    await page.reload();
    await bootGame(page, "/?world=fixture");
    await expect(onboarding).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.locator('[data-action="how-to-play"]').click();
    await expect(onboarding).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(onboarding).toBeHidden();
    await expect(page.locator(".game-menu")).toBeHidden();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("pause menu settings, controls, credits and language switch work", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await page.getByRole("button", { name: "Got it" }).click();
    await page.keyboard.press("Escape");
    const menu = page.locator(".game-menu");
    await expect(menu).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume" })).toBeFocused();

    await page.locator('[data-action="open-settings"]').click();
    await page.locator('[data-action="time"][data-value="night"]').click();
    await page.locator('[data-action="weather"][data-value="rain"]').click();
    await page.locator('[data-action="graphics"][data-value="fast"]').click();
    await page.locator('[data-action="map-theme"][data-value="dark"]').click();
    await page.locator('[data-action="locale"][data-value="pt-PT"]').click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
    await expect(page.locator("#settings summary")).toHaveText("Definições");
    await expect(page.locator("#weather-mode")).toHaveValue("rain");
    await expect(page.locator("#time-mode")).toHaveValue("23");
    await expect(page.locator("#graphics-mode")).toHaveValue("fast");
    await expect(page.locator("#time")).toHaveText(/^23:\d{2}$/);

    await page.locator('[data-action="back"]').click();
    await page.locator('[data-action="open-controls"]').click();
    await expect(page.locator(".game-menu-body")).toContainText("Andar / conduzir");
    await expect(page.locator(".game-menu-body")).toContainText("Bola com trela");
    await page.locator('[data-action="back"]').click();
    await page.locator('[data-action="open-credits"]').click();
    const credits = page.locator(".game-menu-body");
    await expect(credits).toContainText("OpenStreetMap");
    await expect(credits).toContainText("ODbL");
    await expect(credits).toContainText("Copernicus GLO-30");
    await expect(credits).toContainText("originais ou CC0");
    await page.locator('[data-action="back"]').click();
    await page.locator('[data-action="reset-save"]').click();
    await expect(page.locator('[data-action="confirm-reset"]')).toBeVisible();
    await page.locator('[data-action="cancel-reset"]').click();
    await expect(page.locator('[data-action="confirm-reset"]')).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(page.locator("#controls")).toContainText("WASD andar");

    await page.keyboard.press("Escape");
    await page.locator('[data-action="open-settings"]').click();
    await page.locator('[data-action="locale"][data-value="en"]').click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("#settings summary")).toHaveText("Settings");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("loading failure shows retry and the fixture fallback", async ({ page }) => {
    await page.route("**/rapier3d/rapier.js*", (route) => route.abort("internetdisconnected"), {
      times: 1,
    });
    await page.goto("/?world=fixture");
    const loading = page.locator("#loading");
    await expect(loading).toBeVisible();
    await expect(page.locator("#loading button")).toHaveText("Try again");
    await expect(page.locator("#loading-screen")).toHaveClass(/error/);
    await expect(page.locator(".loading-progress")).toBeHidden();
    const fallback = page.locator(".loading-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback.getByRole("link", { name: "Play the fixture world" })).toHaveAttribute(
      "href",
      "?world=fixture",
    );
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("#game")).toHaveAttribute("data-state", "ready", { timeout: 30000 });
    await expect(loading).toBeHidden();
    await expect(page.locator(".onboarding")).toBeVisible();
  });

  test.describe("mobile", () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

    test("onboarding leaves the stick clear and the menu fits the viewport", async ({ page }) => {
      const errors = watchErrors(page);
      await bootGame(page, "/?world=fixture");
      const stick = await page.locator("#touch-stick").boundingBox();
      const card = await page.locator(".onboarding-card").boundingBox();
      expect(stick).not.toBeNull();
      expect(card).not.toBeNull();
      const stickCenter = { x: stick!.x + stick!.width / 2, y: stick!.y + stick!.height / 2 };
      const covered =
        stickCenter.x >= card!.x &&
        stickCenter.x <= card!.x + card!.width &&
        stickCenter.y >= card!.y &&
        stickCenter.y <= card!.y + card!.height;
      expect(covered).toBe(false);
      expect(card!.x).toBeGreaterThanOrEqual(0);
      expect(card!.x + card!.width).toBeLessThanOrEqual(390);

      await page.getByRole("button", { name: "Got it" }).tap();
      await expect(page.locator(".onboarding")).toBeHidden();
      const enter = await page.locator('#controls [data-key="E"]').boundingBox();
      expect(enter?.height ?? 0).toBeGreaterThanOrEqual(44);
      await expect(page.locator("#pause-toggle")).toBeVisible();
      await page.locator("#pause-toggle").tap();
      await expect(page.locator(".game-menu")).toBeVisible();
      await page.locator('[data-action="open-settings"]').tap();
      const panel = await page.locator(".game-menu-panel").boundingBox();
      expect(panel).not.toBeNull();
      expect(panel!.x).toBeGreaterThanOrEqual(0);
      expect(panel!.x + panel!.width).toBeLessThanOrEqual(390);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.locator(".game-menu")).toBeHidden();
      expect(errors, errors.join("\n")).toEqual([]);
    });
  });
});
