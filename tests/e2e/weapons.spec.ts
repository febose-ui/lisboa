import { expect, test, type Page } from "@playwright/test";
import { bootCity, frames, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

interface WeaponsQA {
  readonly weapons: {
    readonly stats: Record<"shots" | "flashes" | "impacts" | "startled" | "reported", number>;
    readonly lastShot?: { readonly weapon: string; readonly distance: number };
    toggle(id: string): boolean;
    fire(): boolean;
  };
  clearWanted(): number;
  teleport(x: number, z: number, heading?: number): Promise<unknown>;
}
const stats = (page: Page) =>
  page.evaluate(() => (window as unknown as { __lisboaQA: WeaponsQA }).__lisboaQA.weapons.stats);
const clearWanted = (page: Page) =>
  page.evaluate(() => (window as unknown as { __lisboaQA: WeaponsQA }).__lisboaQA.clearWanted());

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(300_000);

test("draws, aims, fires, reloads, changes and puts away on foot", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const game = page.locator("#game");
  const hud = page.locator("#weapon-hud");
  await expect(game).toHaveAttribute("data-weapon-state", "stowed");
  await expect(hud).toBeHidden();

  await page.keyboard.press("Digit1");
  await expect(game).toHaveAttribute("data-weapon-state", "ready");
  await expect(hud).toContainText("Brisa P-9");
  await expect(hud).toContainText("12 / ∞");
  await expect(hud).toContainText("R reload");
  await expect(page.locator("#weapon-reticle")).toBeVisible();

  await page.mouse.move(640, 330);
  await page.mouse.down({ button: "right" });
  await expect(game).toHaveAttribute("data-aiming", "true");
  await page.mouse.down();
  await page.mouse.up();
  await expect(game).toHaveAttribute("data-ammo", "11");
  await page.mouse.up({ button: "right" });
  await expect(game).toHaveAttribute("data-aiming", "false");
  // A shot in the square is heard: people run and the police are after the player.
  await expect(game).toHaveAttribute("data-wanted", /^[1-5]$/, { timeout: 30_000 });
  const first = await stats(page);
  expect(first).toMatchObject({ shots: 1, flashes: 1, reported: 1 });
  expect(first.startled).toBeGreaterThan(0);

  await page.keyboard.press("KeyR");
  await expect(game).toHaveAttribute("data-weapon-state", "reloading");
  await expect(game).toHaveAttribute("data-weapon-state", "ready", { timeout: 10_000 });
  await expect(game).toHaveAttribute("data-ammo", "12");

  await page.keyboard.press("Digit2");
  await expect(game).toHaveAttribute("data-weapon", "nortada");
  await expect(hud).toContainText("Nortada C-4");
  await page.mouse.down();
  await expect
    .poll(async () => Number(await game.getAttribute("data-ammo")), { timeout: 10_000 })
    .toBeLessThan(22);
  await page.mouse.up();

  // The same key puts it away; Q does too, and punches again once hands are free.
  await page.keyboard.press("Digit2");
  await expect(game).toHaveAttribute("data-weapon-state", "stowed");
  await expect(hud).toBeHidden();
  await page.keyboard.press("Digit1");
  await page.keyboard.press("KeyQ");
  await expect(game).toHaveAttribute("data-weapon-state", "stowed");
  await expect(game).toHaveAttribute("data-player-action", "move");
  await page.keyboard.press("KeyQ");
  await expect(game).toHaveAttribute("data-player-action", "punch");
  await clearWanted(page);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("puts the weapon away for menus, the map, photos and cars", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const game = page.locator("#game");
  const draw = async () => {
    await frames(page);
    await page.keyboard.press("Digit1");
    await expect(game).toHaveAttribute("data-weapon-state", "ready");
  };
  const away = async () => {
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    await expect(page.locator("#weapon-hud")).toBeHidden();
  };
  await draw();
  await page.locator("#game-pause").click();
  await away();
  await page.keyboard.press("Digit1"); // Nothing is drawn behind a menu.
  await away();
  await page.keyboard.press("Escape");
  await expect(game).toHaveAttribute("data-screen", "play");

  await draw();
  await page.keyboard.press("KeyO");
  await away();
  await page.keyboard.press("KeyO");
  if (
    await page.evaluate(() =>
      Boolean(
        (window as never as { __lisboaQA: { photo: { state?: { active?: boolean } } } }).__lisboaQA
          .photo.state?.active,
      ),
    )
  )
    await page.keyboard.press("Escape");

  await draw();
  await page.keyboard.press("KeyE");
  await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
  await away();
  await page.keyboard.press("Digit2"); // The keys do nothing at the wheel.
  await away();
  await page.keyboard.press("KeyE");
  await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 15_000 });
  await draw();
  expect(errors, errors.join("\n")).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("touch buttons draw, aim, fire, reload and put away", async ({ page }) => {
    const errors = watchErrors(page);
    await bootCity(page);
    const game = page.locator("#game");
    const button = (action: string) => page.locator(`[data-weapon-action="${action}"]`);
    await expect(button("draw")).toBeVisible();
    await expect(button("fire")).toBeHidden();
    await button("draw").tap();
    await expect(game).toHaveAttribute("data-weapon-state", "ready");
    await button("aim").tap();
    await expect(game).toHaveAttribute("data-aiming", "true");
    await button("aim").tap();
    await expect(game).toHaveAttribute("data-aiming", "false");
    await button("fire").tap();
    await expect(game).toHaveAttribute("data-ammo", "11");
    await button("reload").tap();
    await expect(game).toHaveAttribute("data-weapon-state", "reloading");
    await expect(game).toHaveAttribute("data-ammo", "12", { timeout: 10_000 });
    await button("switch").tap();
    await expect(game).toHaveAttribute("data-weapon", "nortada");
    await button("draw").tap();
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
