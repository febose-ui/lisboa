import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

interface WeaponsQA {
  readonly stats: {
    readonly shots: number;
    readonly flashes: number;
    readonly tracers: number;
    readonly impacts: number;
    readonly hazards: number;
  };
  fire(): boolean;
}

test.describe("stylized weapons", () => {
  test("draws, aims, fires, reloads and stows on foot with zero console errors", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    const game = page.locator("#game");
    await page.getByRole("button", { name: "Got it" }).click();

    await expect(page.locator("#weapon-hud")).toBeVisible();
    await expect(game).toHaveAttribute("data-weapon", "brisa");
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    await expect(game).toHaveAttribute("data-ammo", "12");
    await expect(page.locator("#weapon-hud")).toContainText("Brisa P-9");
    await expect(page.locator("#weapon-hud")).toContainText("12 / ∞");

    await page.keyboard.press("KeyQ");
    await expect(game).toHaveAttribute("data-weapon-state", "ready");
    await expect(page.locator("#weapon-reticle")).toBeVisible();

    const canvas = page.locator("#game canvas").first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: "right" });
    await expect(game).toHaveAttribute("data-aiming", "true");
    await page.mouse.up({ button: "right" });
    await expect(game).toHaveAttribute("data-aiming", "false");

    await page.mouse.down({ button: "left" });
    await page.mouse.up({ button: "left" });
    await expect(game).toHaveAttribute("data-ammo", "11", { timeout: 10_000 });
    await expect(game).toHaveAttribute("data-weapon-shots", "1");
    await expect(game).toHaveAttribute("data-weapon-flashes", "1");
    await expect(game).toHaveAttribute("data-weapon-tracers", "1");
    await expect(game).toHaveAttribute("data-weapon-impacts", "1");
    await expect(page.locator("#weapon-hud")).toContainText("11 / ∞");

    await page.keyboard.press("KeyR");
    await expect(game).toHaveAttribute("data-weapon-state", "reloading");
    await expect(game).toHaveAttribute("data-weapon-state", "ready", { timeout: 10_000 });
    await expect(game).toHaveAttribute("data-ammo", "12");
    await expect(game).toHaveAttribute("data-weapon-reloads", "1");

    await page.keyboard.press("Digit2");
    await expect(game).toHaveAttribute("data-weapon", "nortada");
    await expect(game).toHaveAttribute("data-ammo", "24");
    await expect(page.locator("#weapon-hud")).toContainText("Nortada C-4");
    await page.mouse.down({ button: "left" });
    await page.mouse.up({ button: "left" });
    await expect
      .poll(async () => Number(await game.getAttribute("data-ammo")), { timeout: 10_000 })
      .toBeLessThan(24);

    await page.keyboard.press("KeyQ");
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    await page.keyboard.press("KeyE");
    await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 10_000 });
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    await expect(page.locator("#weapon-hud")).toBeHidden();
    await page.keyboard.press("KeyE");
    await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 10_000 });
    await expect(page.locator("#weapon-hud")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test.describe("touch", () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

    test("touch buttons draw, aim, fire and reload", async ({ page }) => {
      const errors = watchErrors(page);
      await bootGame(page, "/?world=fixture");
      const game = page.locator("#game");
      await page.getByRole("button", { name: "Got it" }).tap();
      const dock = page.locator("#weapon-dock");
      await expect(dock).toBeVisible({ timeout: 10_000 });

      await page.locator('[data-weapon-action="draw"]').tap();
      await expect(game).toHaveAttribute("data-weapon-state", "ready");
      await page.locator('[data-weapon-action="aim"]').tap();
      await expect(game).toHaveAttribute("data-aiming", "true");
      await page.locator('[data-weapon-action="aim"]').tap();
      await expect(game).toHaveAttribute("data-aiming", "false");
      await page.locator('[data-weapon-action="fire"]').tap();
      await expect(game).toHaveAttribute("data-ammo", "11", { timeout: 10_000 });
      await page.locator('[data-weapon-action="reload"]').tap();
      await expect(game).toHaveAttribute("data-weapon-state", "reloading");
      await expect(game).toHaveAttribute("data-weapon-state", "ready", { timeout: 10_000 });
      await expect(game).toHaveAttribute("data-ammo", "12");
      expect(errors, errors.join("\n")).toEqual([]);
    });
  });

  test("firing in public raises wanted heat and triggers patrol response", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=plaza");
    const game = page.locator("#game");
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(game).toHaveAttribute("data-world", "real", { timeout: 60_000 });
    await expect(page.locator("#weapon-hud")).toBeVisible({ timeout: 30_000 });
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    await page.keyboard.press("KeyQ");
    await expect(game).toHaveAttribute("data-weapon-state", "ready");
    const fired = await page.evaluate(() => {
      const qa = (window as unknown as { __lisboaQA?: { weapons?: WeaponsQA } }).__lisboaQA;
      return qa?.weapons?.fire() ?? false;
    });
    expect(fired).toBe(true);
    await expect(game).toHaveAttribute("data-wanted", /^[1-5]$/, { timeout: 30_000 });
    const stats = await page.evaluate(() => {
      const qa = (window as unknown as { __lisboaQA?: { weapons?: WeaponsQA } }).__lisboaQA;
      return qa?.weapons?.stats;
    });
    expect(stats?.hazards).toBeGreaterThan(0);
    expect(stats?.flashes).toBeGreaterThan(0);
    expect(stats?.tracers).toBeGreaterThan(0);
    await expect(game).toHaveAttribute("data-police", /^[1-9]/, { timeout: 180_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
