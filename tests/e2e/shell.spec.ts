import { expect, test, type Page } from "@playwright/test";
import { frames } from "./support/city";
import { freeRoam, openTitle, serveTown, startGame, watchTownErrors } from "./support/town";

const action = (page: Page, view: string, name: string) =>
  page.locator(`[data-view="${view}"] [data-action="${name}"]`);
const onBody = (page: Page) => page.evaluate(() => document.activeElement === document.body);

test("a first game teaches one step at a time and remembers that lessons were skipped", async ({
  page,
}) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await expect(action(page, "title", "continue")).toBeHidden();
  await startGame(page, true);
  const card = page.locator(".game-onboarding");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-lesson", "walk");
  await expect(card.locator("p")).toContainText("W A S D");
  await expect(page.locator(".mission-current")).toContainText("envelope");
  await card.getByRole("button", { name: "Skip" }).click();
  await expect(card).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("lisboa:first-drive"))).toBe("1");

  await page.keyboard.press("Escape");
  await action(page, "pause", "help").click();
  await expect(page.locator(".game-help dt")).toHaveCount(9);
  await expect(page.locator(".game-help")).toContainText("W A S D");
  await page.keyboard.press("Escape");
  await expect(action(page, "pause", "resume")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a new game asks before it replaces the automatic save", async ({ page }) => {
  await openTitle(page);
  await startGame(page);
  await page.waitForFunction(() => localStorage.getItem("lisboa-autosave-v1") !== null);
  await page.reload();
  await expect(page.locator("#game")).toHaveAttribute("data-screen", "title", { timeout: 90_000 });
  const saved = await page.evaluate(() => localStorage.getItem("lisboa-autosave-v1"));
  await action(page, "title", "new").click();
  await expect(page.locator('[data-view="restart"]')).toContainText("replaces your automatic save");
  await page.keyboard.press("Escape");
  await expect(action(page, "title", "continue")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("lisboa-autosave-v1"))).toBe(saved);
  await action(page, "title", "new").click();
  await action(page, "restart", "restart").click();
  await expect(page.locator("#game")).toHaveAttribute("data-screen", "play");
});

test("large high-contrast text leaves the lesson, objective and radar readable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "lisboa:settings",
      JSON.stringify({ language: "pt-PT", highContrast: true, textScale: 1.5 }),
    ),
  );
  await openTitle(page);
  await startGame(page, true);
  await page.evaluate(() => document.fonts.ready);
  const objective = page.locator(".mission-current");
  const lesson = page.locator(".game-onboarding");
  const radar = page.locator(".drive-radar");
  for (const item of [objective, lesson, radar]) await expect(item).toBeInViewport({ ratio: 1 });
  const a = (await objective.boundingBox())!;
  const b = (await lesson.boundingBox())!;
  const c = (await radar.boundingBox())!;
  expect(a.y + a.height).toBeLessThan(b.y);
  expect(b.y + b.height).toBeLessThan(c.y);
  expect(await objective.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("settings are stored, applied at once and survive a reload", async ({ page }) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await action(page, "title", "settings").click();
  await page.locator('[data-tab="accessibility"]').click();
  await page.locator('[name="highContrast"]').check();
  await page.locator('[data-tab="language"]').click();
  await page.locator('[name="language"]').selectOption("pt-PT");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.locator('[data-view="settings"] h2')).toHaveText("Definições");
  await page.reload();
  await expect(page.locator("#game")).toHaveAttribute("data-screen", "title", { timeout: 90_000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(action(page, "title", "new")).toHaveText("Novo jogo");
  await action(page, "title", "settings").click();
  await page.locator('[data-tab="accessibility"]').click();
  await expect(page.locator('[name="highContrast"]')).toBeChecked();
  expect(errors).toEqual([]);
});

test("credits list the map sources with safe external links", async ({ page }) => {
  await openTitle(page);
  await action(page, "title", "credits").click();
  const credits = page.locator('[data-view="credits"]');
  await expect(credits).toContainText("OpenStreetMap");
  await expect(credits).toContainText("ODbL");
  const links = credits.locator("a[href^='http']");
  await expect(links).not.toHaveCount(0);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener|noreferrer/);
  }
});

test.describe("in a Portuguese browser", () => {
  test.use({ locale: "pt-PT" });

  test("the first visit starts in European Portuguese", async ({ page }) => {
    await openTitle(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
    await expect(action(page, "title", "new")).toHaveText("Novo jogo");
    await expect(action(page, "title", "help")).toHaveText("Como jogar");
  });
});

test("a failed load offers another try and the practice area", async ({ page }) => {
  await serveTown(page);
  await page.context().route(/\/lisbon\/manifest\.json/, (route) => route.abort());
  await page.goto("/?gfx=low&traffic=0");
  const shell = page.locator("#loading-shell");
  await expect(shell).toHaveAttribute("role", "alert", { timeout: 60_000 });
  await expect(shell).toContainText("The game could not load.");
  await expect(shell.getByRole("button", { name: "Try again" })).toBeFocused();
  await shell.getByRole("link", { name: "Open the practice area" }).click();
  await expect(page.locator("#game")).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
});

test("menus, map and phone trap Tab and give the keyboard back to the game", async ({ page }) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await startGame(page);

  for (const [open, dialog] of [
    ["#road-map", ".lisboa-map-panel"],
    ["#game-pause", ".game-menu-panel"],
  ] as const) {
    const button = page.locator(open);
    const panel = page.locator(dialog);
    await button.click();
    await expect(panel).toBeVisible({ timeout: 60_000 });
    for (const key of ["Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
      await page.keyboard.press(key);
      expect(await panel.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect.poll(() => onBody(page)).toBe(true);
    await frames(page);

    await page.keyboard.press("Shift");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
    await frames(page);
    await button.evaluate((node) => node.blur());
  }

  await page.keyboard.press("KeyP");
  const phone = page.locator(".lisboa-phone");
  await expect(phone).toBeVisible();
  for (let press = 0; press < 4; press += 1) {
    await page.keyboard.press("Shift+Tab");
    expect(await phone.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(phone).toBeHidden();
  expect(errors).toEqual([]);
});

test("Tab moves along focused buttons and otherwise switches character", async ({ page }) => {
  await openTitle(page);
  await startGame(page);
  await freeRoam(page);
  const game = page.locator("#game");
  await page.keyboard.press("Shift");
  await page.locator("#road-map").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#game-pause")).toBeFocused();
  await expect(game).toHaveAttribute("data-character", "rui");
  await page.locator("#game-pause").evaluate((node) => node.blur());

  await page.keyboard.down("Tab");
  const wheel = page.locator("#character-wheel");
  await expect(wheel).toBeVisible();
  await expect(wheel.locator('[data-character="rui"]')).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(wheel.locator('[data-character="amelia"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.up("Tab");
  await expect(wheel).toBeHidden();
  await expect(game).toHaveAttribute("data-character", "rui");
  await expect.poll(() => onBody(page)).toBe(true);
});

test("dragging the view turns the direction the player walks", async ({ page }) => {
  await openTitle(page);
  await startGame(page);
  const position = async () =>
    (await page.locator("#game").getAttribute("data-position"))!.split(",").map(Number) as [
      number,
      number,
    ];
  const bearing = async () => {
    const [x, z] = await position();
    const moved = async () => {
      const [nowX, nowZ] = await position();
      return Math.hypot(nowX - x, nowZ - z);
    };
    await page.keyboard.down("KeyW");
    await expect.poll(moved, { timeout: 40_000 }).toBeGreaterThan(2);
    const [toX, toZ] = await position();
    await page.keyboard.up("KeyW");
    return Math.atan2(-(toX - x), -(toZ - z));
  };
  const before = await bearing();
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(800, 300, { steps: 8 });
  await page.mouse.up();
  await frames(page, 5);
  const change = before - (await bearing());
  const turned = Math.abs(Math.atan2(Math.sin(change), Math.cos(change)));
  expect(turned).toBeGreaterThan(0.3);
  expect(turned).toBeLessThan(1.6);
});
