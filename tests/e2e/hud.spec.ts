import { expect, test } from "@playwright/test";
import { frames } from "./support/city";
import { openTitle, startGame, watchTownErrors } from "./support/town";

test("scene settings, focus and clean view work at desktop and phone sizes", async ({ page }) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await startGame(page);
  const settings = page.locator('[data-view="pause"] [data-action="settings"]');
  const pause = page.locator("#game-pause");
  const weather = page.locator("#weather-mode");
  await pause.click();
  await settings.click();
  await page.locator('[data-tab="display"]').click();
  await weather.selectOption("rain");
  await page.keyboard.press("Escape");
  await expect(weather).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await settings.click();
  await expect(weather).toHaveValue("rain");
  await page.keyboard.press("F2");
  await expect(weather).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(pause).toBeVisible();
  await page.keyboard.press("F2");
  for (const selector of ["#game-pause", "#controls", ".drive-radar canvas", "#mission-current"])
    await expect(page.locator(selector)).toBeHidden();
  await expect(page.locator(".drive-attribution")).toBeVisible();
  await page.keyboard.press("F2");
  await expect(pause).toBeVisible();
  await expect(weather).toBeHidden();
  await page.keyboard.press("F2");
  await page.mouse.move(180, 400);
  await page.mouse.down();
  await page.mouse.move(260, 400);
  await page.mouse.up();
  await expect(pause).toBeHidden();
  await page.mouse.click(180, 400);
  await expect(pause).toBeVisible();
  expect(errors).toEqual([]);
});

test("a remapped clean view survives reload and never obscures a dialog or danger", async ({
  page,
}) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await page.locator('[data-view="title"] [data-action="settings"]').click();
  await page.locator('[data-tab="bindingTitle"]').click();
  await page.locator('[data-key="F2"]').click();
  await page.keyboard.press("KeyK");
  await expect(page.locator('[data-key="F2"]')).toHaveText("K");
  await page.reload();
  await expect(page.locator("#game")).toHaveAttribute("data-screen", "title", { timeout: 90000 });
  await startGame(page);
  const radar = page.locator(".drive-radar canvas");
  await page.keyboard.press("F2");
  await expect(radar).toBeVisible();
  await page.keyboard.press("KeyK");
  await expect(radar).toBeHidden();
  await page.keyboard.press("KeyP");
  await expect(page.locator(".lisboa-phone")).toBeVisible({ timeout: 60000 });
  await page.keyboard.press("KeyK");
  await expect(page.locator(".lisboa-phone")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(radar).toBeHidden();
  await page.keyboard.press("KeyK");
  await expect(radar).toBeVisible();
  await page.keyboard.press("KeyK");
  await page.evaluate(() =>
    (window as unknown as { __lisboaQA: { injure(damage: number): void } }).__lisboaQA.injure(80),
  );
  await expect(radar).toBeVisible();
  await expect(page.locator(".drive-vitals")).toBeVisible();
  await page.keyboard.press("KeyK");
  await expect(radar).toBeVisible();
  expect(errors).toEqual([]);
});

test("a failed mission and dispatch stay readable during hospital and arrest outcomes", async ({
  page,
}) => {
  await openTitle(page);
  await startGame(page);
  await page.keyboard.press("F2");
  await expect(page.locator("#game-pause")).toBeHidden();
  await page.evaluate(() =>
    (window as unknown as { __lisboaQA: { injure(damage: number): void } }).__lisboaQA.injure(100),
  );
  await expect(page.locator('.outcome-card[data-kind="hospital"]')).toBeVisible({ timeout: 60000 });
  await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "failed");
  await expect(page.locator(".drive-notice")).toBeVisible();
  await expect(page.locator("#game")).not.toHaveAttribute("data-clean-view", "true");
  const warning = (await page.locator(".drive-notice").boundingBox())!;
  const outcome = (await page.locator(".outcome-card").boundingBox())!;
  expect(warning.y).toBeGreaterThan(outcome.y + outcome.height);
  for (const kind of ["hospital", "detained"]) {
    const gap = await page.evaluate((kind) => {
      document.querySelector<HTMLElement>("#game")!.dataset.outcome = kind;
      const caption = document.querySelector<HTMLElement>(".sound-caption")!;
      caption.hidden = false;
      caption.dataset.dispatch = "true";
      caption.firstElementChild!.textContent = "Dispatch · All units, return to patrol.";
      const hint = document.querySelector("#controls")!.getBoundingClientRect();
      const message = caption.getBoundingClientRect();
      return { gap: hint.top - message.bottom, caption: message.height, hint: hint.height };
    }, kind);
    expect(gap.caption).toBeGreaterThan(0);
    expect(gap.hint).toBeGreaterThan(0);
    expect(gap.gap).toBeGreaterThan(0);
  }
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("More enters clean view and a tap on the street restores controls", async ({ page }) => {
    await openTitle(page);
    await startGame(page);
    await page.locator("#touch-tools summary").tap();
    await page.locator('#touch-tools [data-code="F2"]').tap();
    await frames(page);
    await expect(page.locator("#touch-stick")).toBeHidden();
    await expect(page.locator("#touch-tools")).toBeHidden();
    await page.touchscreen.tap(180, 400);
    await expect(page.locator("#touch-stick")).toBeVisible();
    await expect(page.locator("#touch-tools")).toBeVisible();
  });
});
