import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

const hasLisbon = existsSync(new URL("../../public/lisbon/road-graph.json.gz", import.meta.url));

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  expect(rect, "element is laid out").not.toBeNull();
  return rect!;
}

function overlaps(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number },
): boolean {
  const width =
    Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
  const height =
    Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
  return width > 1 && height > 1;
}

async function activeAction(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active instanceof HTMLElement ? (active.dataset.action ?? null) : null;
  });
}

test.describe("keyboard, focus and persistence", () => {
  test("onboarding traps Tab inside the card and Escape only dismisses it", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    const onboarding = page.locator(".onboarding");
    await expect(onboarding).toBeVisible();
    await expect(page.getByRole("button", { name: "Got it" })).toBeFocused();

    const forward: (string | null)[] = [];
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press("Tab");
      forward.push(await activeAction(page));
    }
    expect(forward).toEqual(["skip", "controls", "dismiss", "skip"]);

    await page.keyboard.press("Shift+Tab");
    expect(await activeAction(page)).toBe("dismiss");

    await page.keyboard.press("Escape");
    await expect(onboarding).toBeHidden();
    await expect(page.locator(".game-menu")).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume" })).toBeFocused();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("settings buttons show the active choice at once and restore after reload", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);
    await page.keyboard.press("Escape");
    await page.locator('[data-action="open-settings"]').click();
    const pressed = (value: string) =>
      page
        .locator(`[data-action="${value}"]`)
        .evaluateAll((nodes) =>
          nodes
            .map(
              (node) =>
                `${(node as HTMLElement).dataset.value}:${node.getAttribute("aria-pressed")}`,
            )
            .join(","),
        );
    await page.locator('[data-action="time"][data-value="night"]').click();
    expect(await pressed("time")).toContain("night:true");
    expect(await pressed("time")).toContain("afternoon:false");
    expect(await activeAction(page)).toBe("time");
    await page.locator('[data-action="weather"][data-value="rain"]').click();
    expect(await pressed("weather")).toContain("rain:true");
    await page.locator('[data-action="units"][data-value="imperial"]').click();
    expect(await pressed("units")).toContain("imperial:true");
    await page.locator('[data-action="graphics"][data-value="balanced"]').click();
    expect(await pressed("graphics")).toContain("balanced:true");
    const arrows = page.locator('[data-action="toggle-arrows"]');
    expect(await arrows.getAttribute("aria-pressed")).toBe("true");
    await arrows.click();
    expect(await page.locator('[data-action="toggle-arrows"]').getAttribute("aria-pressed")).toBe(
      "false",
    );

    await page.reload();
    await bootGame(page, "/?world=fixture");
    await expect(page.locator("#time")).toHaveText(/^23:0\d$/);
    await expect(page.locator("#weather-mode")).toHaveValue("rain");
    await dismissOnboarding(page);
    await page.keyboard.press("Escape");
    await page.locator('[data-action="open-settings"]').click();
    expect(await pressed("time")).toContain("night:true");
    expect(await pressed("weather")).toContain("rain:true");
    expect(await pressed("units")).toContain("imperial:true");
    expect(await pressed("graphics")).toContain("balanced:true");
    expect(await page.locator('[data-action="toggle-arrows"]').getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("phone portrait layout", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("onboarding actions stay in view and the character wheel fits", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    const card = await box(page.locator(".onboarding-card"));
    const gotIt = await box(page.getByRole("button", { name: "Got it" }));
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.y + card.height).toBeLessThanOrEqual(844);
    expect(gotIt.y + gotIt.height).toBeLessThanOrEqual(844);
    expect(gotIt.width).toBeGreaterThan(200);
    await page.getByRole("button", { name: "Got it" }).tap();
    await expect(page.locator(".onboarding")).toBeHidden();

    await page.locator("#character-switch").tap();
    const wheel = page.locator("#character-wheel");
    await expect(wheel).toBeVisible();
    const panel = await box(page.locator(".character-wheel-panel"));
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(390);
    const slots = await page.locator(".character-slot").all();
    expect(slots.length).toBe(3);
    for (const slot of slots) {
      const rect = await box(slot);
      expect(rect.x).toBeGreaterThanOrEqual(panel.x - 1);
      expect(rect.x + rect.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
    }
    await page.keyboard.press("Escape");
    await expect(wheel).toBeHidden();
    await expect(page.locator("#character-switch")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("phone landscape layout", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test("onboarding, toolbar, weapon dock and switch stay clear of each other", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    const gotIt = await box(page.getByRole("button", { name: "Got it" }));
    expect(gotIt.y).toBeGreaterThanOrEqual(0);
    expect(gotIt.y + gotIt.height).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Got it" }).tap();
    await expect(page.locator(".onboarding")).toBeHidden();

    const toolbar = await box(page.locator(".hud-secondary"));
    const switchButton = await box(page.locator("#character-switch"));
    expect(overlaps(toolbar, switchButton)).toBe(false);
    const weaponHud = await box(page.locator("#weapon-hud"));
    expect(overlaps(toolbar, weaponHud)).toBe(false);
    const dock = await box(page.locator("#weapon-dock"));
    expect(overlaps(dock, weaponHud)).toBe(false);
    expect(overlaps(dock, switchButton)).toBe(false);
    for (const rect of [switchButton, dock, weaponHud]) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(844);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.y + rect.height).toBeLessThanOrEqual(390);
    }

    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    const menu = await box(page.locator(".game-menu-panel"));
    expect(menu.y).toBeGreaterThanOrEqual(0);
    expect(menu.y + menu.height).toBeLessThanOrEqual(390);
    await page.keyboard.press("Escape");
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("real Lisbon dialogs", () => {
  test.skip(!hasLisbon, "Requires the local Lisbon build");

  test("map, phone, pause and character wheel keep focus and hide closed dialogs", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    await bootGame(page, "/");
    await dismissOnboarding(page);

    // Keyboard-only mission briefing: J opens the panel, Tab stays in the toolbar.
    await page.keyboard.press("j");
    await expect(page.locator("#mission-panel")).toHaveAttribute("open", "");
    await expect(page.locator("#mission-list")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Start" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator("#mission-list")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#mission-panel")).not.toHaveAttribute("open", "");

    await page.keyboard.press("m");
    const mapPanel = page.locator(".lisboa-map-panel");
    await expect(mapPanel).toBeVisible({ timeout: 90_000 });
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.action),
    ).toBe("zoom-out");
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("button", { name: "Belém", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.action),
    ).toBe("zoom-out");
    await expect(page.locator(".lisboa-places")).toHaveAttribute("aria-label", "Destinations");
    await page.getByRole("button", { name: "Rossio", exact: true }).click();
    await expect(page.locator(".lisboa-map-place")).toContainText("T to travel");
    await page.keyboard.press("Escape");
    await expect(mapPanel).toBeHidden();

    // Every closed dialog must carry `hidden`, so Escape opens the pause menu
    // instead of being swallowed by an invisible dialog.
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.locator('.game-menu [data-action="resume"]').click();
    await expect(page.locator(".game-menu")).toBeHidden();

    // The character wheel opens on Tab once the map dialogs are hidden and
    // the pointer is back on the scene.
    await page.mouse.click(200, 300);
    await page.keyboard.down("Tab");
    await expect(page.locator("#character-wheel")).toBeVisible();
    await page.keyboard.up("Tab");
    await expect(page.locator("#character-wheel")).toBeHidden();

    await page.keyboard.press("p");
    const phone = page.locator(".lisboa-phone");
    await expect(phone).toBeVisible();
    await expect(page.getByRole("tab", { name: "GPS" })).toHaveAttribute("aria-selected", "true");
    const gpsTab = page.getByRole("tab", { name: "GPS" });
    await gpsTab.focus();
    await expect(gpsTab).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Messages" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tab", { name: "Messages" })).toBeFocused();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "About" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(phone).toBeHidden();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
