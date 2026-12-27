import { expect, test, type Page } from "@playwright/test";
import { frames } from "./support/city";
import { openTitle, startGame, watchTownErrors } from "./support/town";

async function settings(page: Page) {
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="settings"]').click();
}

test("map, radar, scene and locale choices apply in play and survive reload", async ({ page }) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await startGame(page);
  await page.keyboard.press("KeyM");
  await expect(page.locator(".lisboa-map-panel")).toBeVisible({ timeout: 60000 });
  await page.keyboard.press("Escape");
  const game = page.locator("#game");
  await expect(game).toHaveAttribute("data-waypoint", "");
  await expect(page.locator("#mission-current")).toContainText(/envelope.*\d+ m/);
  await expect(page.locator(".lisboa-gps")).not.toContainText("Rossio");
  await settings(page);
  await page.locator('[data-tab="display"]').click();
  await page.locator("#time-mode").selectOption("23");
  await page.locator("#weather-mode").selectOption("rain");
  await page.locator('[data-tab="map"]').click();
  await page.locator('[name="minimap"]').selectOption("north");
  await page.locator('[name="units"]').selectOption("imperial");
  await page.locator('[name="theme"]').selectOption("dark");
  await page.locator('[name="oneWayArrows"]').uncheck();
  await page.locator('[name="labels"]').uncheck();
  await page.locator('[data-tab="language"]').click();
  await page.locator('[name="language"]').selectOption("pt-PT");
  await expect(page.locator('[data-tab="map"]')).toHaveText("Mapa e radar");
  await expect(page.locator(".lisboa-live-map")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".drive-radar canvas")).toHaveAttribute("data-orientation", "north");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("#mission-current")).toContainText(/Recolha.*\d+ ft/);
  await page.keyboard.press("KeyP");
  const rossio = page.locator('[data-action="plan-destination"][data-id="rossio"]');
  await expect(rossio).toContainText(/\d,\d mi/);
  await rossio.click();
  await frames(page);
  await expect(game).toHaveAttribute("data-waypoint", /^-?\d+,-?\d+$/);
  await expect(page.locator(".lisboa-gps")).toContainText(/Rossio.*\d,\d mi/);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("lisboa:settings")!));
  expect(stored).toMatchObject({
    language: "pt-PT",
    minimap: "north",
    theme: "dark",
    labels: false,
    oneWayArrows: false,
    units: "imperial",
    hour: "23",
    weather: "rain",
  });
  await page.reload();
  await expect(game).toHaveAttribute("data-screen", "title", { timeout: 90000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await page.locator('[data-action="continue"]').click();
  await expect(page.locator(".game-onboarding")).toBeHidden();
  await expect(page.locator("#weather-mode")).toHaveValue("rain");
  await expect(page.locator("#time-mode")).toHaveValue("23");
  await page.keyboard.press("KeyM");
  await expect(page.locator(".lisboa-map-panel")).toBeVisible({ timeout: 60000 });
  await expect(page.locator(".lisboa-live-map")).toHaveAttribute("data-theme", "dark");
  await page.keyboard.press("Escape");
  await page.evaluate(() =>
    (
      window as unknown as {
        __lisboaQA: {
          teleport(
            x: number,
            z: number,
            heading: number,
            drive: boolean,
            speed: number,
          ): Promise<unknown>;
        };
      }
    ).__lisboaQA.teleport(0, 0, 0, true, 10),
  );
  await expect(page.locator(".drive-speed")).toBeVisible();
  await expect(page.locator(".drive-speed")).toContainText("mph");
  await settings(page);
  await page.locator('[data-tab="map"]').click();
  await expect(page.locator('[name="labels"]')).not.toBeChecked();
  await expect(page.locator('[name="oneWayArrows"]')).not.toBeChecked();
  await page.locator('[name="units"]').selectOption("metric");
  await page.locator('[name="minimap"]').selectOption("heading");
  await expect(page.locator(".drive-speed")).toContainText("km/h");
  await expect(page.locator(".drive-radar canvas")).toHaveAttribute("data-orientation", "heading");
  expect(errors).toEqual([]);
});

test("cancel keeps all progress, confirmation wipes it and the next save starts fresh", async ({
  page,
}) => {
  const errors = watchTownErrors(page);
  await openTitle(page);
  await startGame(page);
  await page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: { addMoney(amount: number): void } }).__lisboaQA;
    qa.addMoney(1234);
    localStorage.setItem("lisboa:miradouros", '["graça"]');
  });
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="missions"]').click();
  await page.locator("#mission-abandon").click();
  await page.locator("#mission-save").click();
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="settings"]').click();
  await page.locator('[data-tab="language"]').click();
  await page.locator('[name="language"]').selectOption("pt-PT");
  await expect(page.locator('[data-tab="language"]')).toHaveText("Idioma e gravações");
  const read = () =>
    page.evaluate(() => ({
      manual: localStorage.getItem("lisboa-gameplay-v1"),
      automatic: localStorage.getItem("lisboa-autosave-v1"),
      viewpoints: localStorage.getItem("lisboa:miradouros"),
      settings: localStorage.getItem("lisboa:settings"),
      learned: localStorage.getItem("lisboa:first-drive"),
    }));
  const prior = await read();
  expect(JSON.parse(prior.manual!)).toMatchObject({
    moneyEur: 1234,
    failedMissionIds: ["dispatch-at-dawn"],
  });
  expect(prior.automatic).toBeTruthy();
  const erase = page.locator('[data-action="reset-save"]');
  await erase.click();
  await expect(page.locator('[data-view="erase"] [data-action="back"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(erase).toBeFocused();
  expect(await read()).toEqual(prior);
  await erase.click();
  await Promise.all([
    page.waitForEvent("load"),
    page.locator('[data-action="confirm-reset"]').click(),
  ]);
  await expect(page.locator("#game")).toHaveAttribute("data-screen", "title", { timeout: 90000 });
  expect(await read()).toEqual({ ...prior, manual: null, automatic: null, viewpoints: null });
  await expect(page.locator('[data-action="continue"]')).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await startGame(page, true);
  await expect(page.locator(".game-onboarding")).toBeHidden();
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="missions"]').click();
  await page.locator("#mission-save").click();
  const clean = await read();
  for (const save of [clean.manual, clean.automatic]) {
    expect(JSON.parse(save!)).toMatchObject({
      moneyEur: 0,
      health: 100,
      failedMissionIds: [],
      completedMissionIds: [],
      mission: { status: "active", missionId: "dispatch-at-dawn" },
    });
  }
  expect(errors).toEqual([]);
});

test("credits name each bundled town source and open it safely", async ({ page }) => {
  await openTitle(page);
  await page.locator('[data-view="title"] [data-action="credits"]').click();
  const credits = page.locator(".game-credit-sources");
  for (const source of [
    "OpenStreetMap",
    "ODbL-1.0",
    "Copernicus DEM GLO-30",
    "Airbus Defence and Space",
  ])
    await expect(credits).toContainText(source);
  const links = credits.locator("a");
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("href", /^https:\/\//);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener|noreferrer/);
  }
});
