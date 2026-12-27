import { expect, test, type Locator, type Page } from "@playwright/test";
import { freeRoam, openTitle, startGame, watchTownErrors } from "./support/town";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

async function pointer(target: Locator, type: string, pointerId: number, dy = 0) {
  await target.evaluate(
    (node, { type, pointerId, dy }) => {
      const box = node.getBoundingClientRect();
      node.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType: "touch",
          bubbles: true,
          cancelable: true,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2 + box.height * dy,
        }),
      );
    },
    { type, pointerId, dy },
  );
}

async function moves(page: Page) {
  const place = async () =>
    (await page.locator("#game").getAttribute("data-position"))!.split(",").map(Number);
  const [x, z] = await place();
  await expect
    .poll(
      async () => {
        const [nowX, nowZ] = await place();
        return Math.hypot(nowX! - x!, nowZ! - z!);
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0.5);
}

test("a held stick keeps the player walking through the pause menu and the wheel", async ({
  page,
}) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await startGame(page);
  await freeRoam(page);
  const stick = page.locator("#touch-stick");
  await pointer(stick, "pointerdown", 1);
  await pointer(stick, "pointermove", 1, -0.42);
  await moves(page);

  await page.locator("#game-pause").tap();
  await page.locator('[data-view="pause"] [data-action="resume"]').tap();
  await moves(page);

  await page.locator("#character-switch").tap();
  await expect(page.locator("#character-wheel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#character-wheel")).toBeHidden();
  await moves(page);
  await pointer(stick, "pointerup", 1);
  expect(errors).toEqual([]);
});

test("a route leaves the phone controls and menus within reach", async ({ page }) => {
  await openTitle(page);
  await startGame(page);
  await freeRoam(page);
  await page.locator("#road-map").tap();
  const map = page.locator(".lisboa-map-panel");
  await expect(map).toBeVisible({ timeout: 60_000 });
  await expect(map).toContainText("pinch to zoom");
  await map.locator('[data-action="close-map"]').tap();
  await expect(page.locator(".lisboa-live-map .lisboa-gps")).toBeVisible();
  await page.locator("#touch-tools summary").tap();
  await page.locator('#touch-tools button[data-code="KeyP"]').tap();
  await expect(page.locator(".lisboa-phone")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#character-switch").tap();
  await expect(page.locator("#character-wheel")).toBeVisible();
});

for (const [width, height] of [
  [390, 844],
  [844, 390],
] as const)
  test(`the lesson card and touch buttons stay apart at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTitle(page);
    for (const button of await page.locator('[data-view="title"] button:visible').all())
      await expect(button).toBeInViewport({ ratio: 1 });
    await startGame(page, true);
    const boxes = await page
      .locator(
        ".game-onboarding, #touch-stick, #touch-actions, #character-switch, #touch-tools, #road-map, #game-pause, .mission-current",
      )
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const { left, top, right, bottom } = node.getBoundingClientRect();
          return { name: node.id || node.className, left, top, right, bottom };
        }),
      );
    for (const [i, a] of boxes.entries()) {
      expect(a.left, a.name).toBeGreaterThanOrEqual(0);
      expect(a.right, a.name).toBeLessThanOrEqual(width);
      for (const b of boxes.slice(i + 1))
        expect(
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
          `${a.name} over ${b.name}`,
        ).toBe(false);
    }
  });
