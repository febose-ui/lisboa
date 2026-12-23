import { expect, test, type Page } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";

async function waitForReady(page: Page): Promise<void> {
  await expect(page.locator("#game")).toHaveAttribute("data-state", "ready", { timeout: 90_000 });
  await page.waitForFunction(
    () => Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0) >= 5,
    undefined,
    { timeout: 60_000 },
  );
}

async function openSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.locator(".game-menu")).toBeVisible();
  await page.locator('[data-action="open-settings"]').click();
}

test("settings choices are stored and locale survives a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page, "/?world=fixture");
  await page.getByRole("button", { name: "Got it" }).click();

  await openSettings(page);
  await page.locator('[data-action="time"][data-value="night"]').click();
  await page.locator('[data-action="weather"][data-value="rain"]').click();
  await page.locator('[data-action="graphics"][data-value="fast"]').click();
  await page.locator('[data-action="minimap"][data-value="north"]').click();
  await page.locator('[data-action="map-theme"][data-value="dark"]').click();
  await page.locator('[data-action="units"][data-value="imperial"]').click();
  await page.locator('[data-action="toggle-arrows"]').click();
  await page.locator('[data-action="toggle-labels"]').click();
  await page.locator('[data-action="locale"][data-value="pt-PT"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.locator("#settings summary")).toHaveText("Definições");

  const stored = await page.evaluate(() => ({
    locale: localStorage.getItem("lisboa:locale"),
    time: localStorage.getItem("lisboa:time"),
    weather: localStorage.getItem("lisboa:weather"),
    graphics: localStorage.getItem("lisboa:graphics"),
    minimap: localStorage.getItem("lisboa:minimap"),
    theme: localStorage.getItem("lisboa:map-theme"),
    units: localStorage.getItem("lisboa:units"),
    arrows: localStorage.getItem("lisboa:one-way-arrows"),
    labels: localStorage.getItem("lisboa:show-labels"),
    onboarding: localStorage.getItem("lisboa:onboarding"),
  }));
  expect(stored).toEqual({
    locale: "pt-PT",
    time: "23",
    weather: "rain",
    graphics: "fast",
    minimap: "north",
    theme: "dark",
    units: "imperial",
    arrows: "false",
    labels: "false",
    onboarding: "dismissed",
  });

  await page.reload();
  await waitForReady(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.locator("#settings summary")).toHaveText("Definições");
  await expect(page.locator("#controls")).toContainText("WASD andar");
  await expect(page.locator(".onboarding")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".game-menu")).toBeVisible();
  await page.locator('[data-action="open-settings"]').click();
  await expect(page.locator('[data-action="locale"][data-value="pt-PT"]')).toBeVisible();
  expect(errors, errors.join("\n")).toEqual([]);
});

test("confirming reset clears saved progress but keeps preferences", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page, "/?world=fixture");
  await page.getByRole("button", { name: "Got it" }).click();
  await openSettings(page);
  await page.locator('[data-action="locale"][data-value="pt-PT"]').click();
  await page.locator('[data-action="back"]').click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".game-menu")).toBeHidden();

  await page.evaluate(() => {
    localStorage.setItem("lisboa-gameplay-v1", '{"missionId":"taxi-cais-chiado"}');
    localStorage.setItem("lisboa:miradouros", '["graça"]');
  });
  await page.keyboard.press("Escape");
  await page.locator('[data-action="reset-save"]').click();
  await expect(page.locator('[data-action="confirm-reset"]')).toBeVisible();
  await Promise.all([
    page.waitForEvent("load"),
    page.locator('[data-action="confirm-reset"]').click(),
  ]);
  await waitForReady(page);
  const state = await page.evaluate(() => ({
    save: localStorage.getItem("lisboa-gameplay-v1"),
    miradouros: localStorage.getItem("lisboa:miradouros"),
    locale: localStorage.getItem("lisboa:locale"),
    onboarding: localStorage.getItem("lisboa:onboarding"),
  }));
  expect(state).toEqual({
    save: null,
    miradouros: null,
    locale: "pt-PT",
    onboarding: "dismissed",
  });
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.locator(".onboarding")).toBeHidden();
  expect(errors, errors.join("\n")).toEqual([]);
});

test("credits list every bundled source with safe external links", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page, "/?world=fixture");
  await page.getByRole("button", { name: "Got it" }).click();
  await page.keyboard.press("Escape");
  await page.locator('[data-action="open-credits"]').click();
  const cards = page.locator(".menu-credit");
  await expect(cards).toHaveCount(7);
  const body = page.locator(".game-menu-body");
  for (const text of [
    "OpenStreetMap",
    "ODbL",
    "Copernicus GLO-30",
    "Poly Haven",
    "Arvoredo",
    "Candeeiros",
    "Mapzen",
    "original or CC0",
  ]) {
    await expect(body).toContainText(text);
  }
  const links = page.locator(".menu-credit-link");
  await expect(links).toHaveCount(6);
  for (let index = 0; index < 6; index += 1) {
    const link = links.nth(index);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noreferrer noopener");
    expect(await link.getAttribute("href")).toMatch(/^https:\/\//);
  }
  await expect(body).toContainText("fixture");
  await page.locator('[data-action="back"]').click();
  await page.locator('[data-action="open-settings"]').click();
  await page.locator('[data-action="locale"][data-value="pt-PT"]').click();
  await page.locator('[data-action="back"]').click();
  await page.locator('[data-action="open-credits"]').click();
  await expect(page.locator(".game-menu-body")).toContainText("originais ou CC0");
  expect(errors, errors.join("\n")).toEqual([]);
});
