import { expect, test, type Page } from "@playwright/test";
import type { GameplaySnapshot } from "../../src/gameplay/runtime";
import { hasCity } from "./support/city";
import { watchErrors } from "./support/game";
import { holdFrames, installSteps, stepUntil } from "./support/steps";

interface FirstQA {
  readonly mission: GameplaySnapshot;
  readonly car: { id: string; x: number; z: number; speed: number };
  readonly recoveries: number;
}

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(600_000);

/** Holds `keys` until `done`, and returns the game seconds it took. */
async function hold(page: Page, keys: readonly string[], done: string, limit: number) {
  for (const key of keys) await page.keyboard.down(key);
  try {
    return await stepUntil(page, done, limit);
  } finally {
    for (const key of [...keys].reverse()) await page.keyboard.up(key);
  }
}
const lesson = (id: string) =>
  `document.querySelector(".game-onboarding").dataset.lesson === "${id}"`;

test("a new player learns the controls inside Dispatch at Dawn", async ({ page }) => {
  const errors = watchErrors(page);
  await installSteps(page);
  await page.goto("/");
  const game = page.locator("#game");
  await expect(game).toHaveAttribute("data-screen", "title", { timeout: 120_000 });
  await page.keyboard.press("Enter");
  await expect(page.locator('.game-onboarding[data-lesson="walk"]')).toBeVisible({
    timeout: 120_000,
  });
  await holdFrames(page);
  await page.mouse.move(700, 470);
  await page.mouse.down();
  await page.mouse.move(780, 470, { steps: 8 });
  await page.mouse.up();

  const seconds: Record<string, number> = {};
  seconds.envelope = await hold(
    page,
    ["KeyW", "ShiftLeft"],
    "window.__lisboaQA.mission.objectiveIndex === 1",
    60,
  );
  await stepUntil(page, lesson("enter"), 1);
  await expect(page.locator(".onboarding-car")).toContainText("Turquoise hatchback");
  const at = "window.__lisboaQA.player.position";
  seconds.kerb =
    (await hold(page, ["KeyW", "ShiftLeft"], `${at}.z <= -58.5`, 30)) +
    (await hold(page, ["KeyA", "ShiftLeft"], `${at}.x <= -39`, 30)) +
    (await hold(page, ["KeyW", "ShiftLeft"], `${at}.z <= window.__lisboaQA.car.z + 2.4`, 10));
  await page.keyboard.press("KeyE");
  await stepUntil(page, lesson("drive"), 2);
  seconds.drive = await hold(page, ["KeyW"], lesson("brake"), 30);
  seconds.brake = await hold(page, ["Space"], lesson("menus"), 15);
  seconds.menus = await stepUntil(page, 'document.querySelector(".game-onboarding").hidden', 20);
  test.info().annotations.push({ type: "game seconds", description: JSON.stringify(seconds) });
  console.log("Game seconds", seconds);

  const end = await page.evaluate(() => {
    const { mission, car, recoveries } = (window as unknown as { __lisboaQA: FirstQA }).__lisboaQA;
    return { mission, car, recoveries, learned: localStorage.getItem("lisboa:first-drive") };
  });
  expect(end.learned).toBe("1");
  expect(end.recoveries).toBe(0);
  expect(end.car.id).toBe("prototype-car");
  expect(end.mission.missionId).toBe("dispatch-at-dawn");
  expect(end.mission.objective?.id).toBe("printshop");
  expect(errors, errors.join("\n")).toEqual([]);
});
