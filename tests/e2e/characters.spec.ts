import { expect, test, type Page } from "@playwright/test";
import { bootCity, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

interface Person {
  readonly id: string;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly vehicleId: string | null;
  readonly inVehicle: boolean;
}
interface CastQA {
  readonly characters: {
    readonly activeId: string;
    readonly states: readonly Person[];
    readonly changing: boolean;
    switchTo(id: string): Promise<boolean>;
  };
  crime(heat: number): number;
  clearWanted(): number;
  startMission(id: string): boolean;
}
type QAWindow = { __lisboaQA: CastQA };

const person = (page: Page, id: string) =>
  page.evaluate(
    (who) =>
      (window as unknown as QAWindow).__lisboaQA.characters.states.find((s) => s.id === who)!,
    id,
  );
async function playing(page: Page, id: string) {
  await expect(page.locator("#game")).toHaveAttribute("data-character", id, { timeout: 60_000 });
  await page.waitForFunction(
    () => !(window as unknown as QAWindow).__lisboaQA.characters.changing,
    undefined,
    { timeout: 60_000 },
  );
}
/** Down and up in one task, so a slow frame cannot turn the tap into a hold. */
const tapTab = (page: Page) =>
  page.evaluate(() => {
    for (const type of ["keydown", "keyup"])
      window.dispatchEvent(
        new KeyboardEvent(type, { code: "Tab", key: "Tab", bubbles: true, cancelable: true }),
      );
  });
async function walk(page: Page, ms = 700) {
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(ms);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(400);
}
function expectAt(a: Person, b: Person, digits = 1) {
  expect(a.position.x).toBeCloseTo(b.position.x, digits);
  expect(a.position.z).toBeCloseTo(b.position.z, digits);
}

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(300_000);

test("tap cycles, hold opens the wheel, and each keeps a place and a car", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const game = page.locator("#game");
  const wheel = page.locator("#character-wheel");
  await expect(game).toHaveAttribute("data-character", "rui");
  await walk(page);
  const rui = await person(page, "rui");

  await tapTab(page);
  await playing(page, "amelia");
  await expect(page.locator("#character-hud")).toContainText("Amélia");
  const amelia = await person(page, "amelia");
  expect(
    Math.hypot(amelia.position.x - rui.position.x, amelia.position.z - rui.position.z),
  ).toBeGreaterThan(300);
  expectAt(await person(page, "rui"), rui);
  await walk(page);
  const walked = await person(page, "amelia");
  expect(
    Math.hypot(walked.position.x - amelia.position.x, walked.position.z - amelia.position.z),
  ).toBeGreaterThan(0.5);

  // Holding Tab opens the wheel and stops the world until it is let go.
  await page.keyboard.down("Tab");
  await expect(wheel).toBeVisible();
  const frame = await game.getAttribute("data-frame");
  await page.waitForTimeout(400);
  expect(await game.getAttribute("data-frame")).toBe(frame);
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('#character-wheel [data-character="rui"]')).toBeFocused();
  await page.keyboard.up("Tab");
  await expect(wheel).toBeHidden();
  await playing(page, "rui");
  expectAt(await person(page, "rui"), rui);

  // Rui leaves in his car and is back at the wheel when his turn comes round.
  await page.keyboard.press("KeyE");
  await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
  await page.keyboard.down("KeyW");
  await page.waitForFunction(
    () => Number(document.querySelector<HTMLElement>("#game")?.dataset.vehicleSpeed) > 2,
    undefined,
    { timeout: 30_000 },
  );
  await page.keyboard.up("KeyW");
  await page.keyboard.down("Space");
  await page.waitForFunction(
    () =>
      Math.abs(Number(document.querySelector<HTMLElement>("#game")?.dataset.vehicleSpeed)) < 0.2,
    undefined,
    { timeout: 30_000 },
  );
  await page.keyboard.up("Space");
  await page.waitForTimeout(500);
  const driving = await person(page, "rui");
  expect(driving).toMatchObject({ inVehicle: true, vehicleId: "prototype-car" });
  await tapTab(page);
  await playing(page, "amelia");
  await expect(game).toHaveAttribute("data-mode", "on-foot");
  expectAt(await person(page, "amelia"), walked);
  expect(await person(page, "rui")).toMatchObject({ inVehicle: true });
  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.characters.switchTo("rui"));
  await playing(page, "rui");
  await expect(game).toHaveAttribute("data-mode", "vehicle");
  expectAt(await person(page, "rui"), driving, 0);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("stays put while wanted or on a mission, and keeps the story with Rui", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const game = page.locator("#game");
  const notice = page.locator(".drive-notice");
  const qa = <T>(run: (host: CastQA) => T) =>
    page.evaluate(`(${run.toString()})(window.__lisboaQA)`) as Promise<T>;
  await qa((host) => host.crime(0.3));
  await tapTab(page);
  await expect(notice).toContainText("police");
  await expect(game).toHaveAttribute("data-character", "rui");
  await qa((host) => host.clearWanted());
  await expect(game).toHaveAttribute("data-wanted", "0", { timeout: 15_000 });

  expect(await qa((host) => host.startMission("dispatch-at-dawn"))).toBe(true);
  await tapTab(page);
  await expect(notice).toContainText("mission");
  await expect(game).toHaveAttribute("data-character", "rui");
  await page.locator("#mission-panel summary").click();
  await page.locator("#mission-abandon").click();
  await tapTab(page);
  await playing(page, "amelia");
  expect(await qa((host) => host.startMission("dispatch-at-dawn"))).toBe(false);
  await expect(notice).toContainText("Rui");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("the save carries all three, and old saves still load", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page);
  await tapTab(page);
  await playing(page, "amelia");
  await walk(page);
  const amelia = await person(page, "amelia");
  await page.locator("#mission-panel summary").click();
  await page.locator("#mission-save").click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("lisboa-gameplay-v1")!));
  expect(saved.schemaVersion).toBe(1);
  expect(saved.characters.activeId).toBe("amelia");
  expect(saved.characters.characters).toHaveLength(3);

  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.characters.switchTo("rui"));
  await playing(page, "rui");
  await page.locator("#mission-load").click();
  await playing(page, "amelia");
  expectAt(await person(page, "amelia"), amelia);

  // A save from before there was a cast keeps whoever is being played.
  await page.evaluate(() => {
    const old = JSON.parse(localStorage.getItem("lisboa-gameplay-v1")!);
    delete old.characters;
    localStorage.setItem("lisboa-gameplay-v1", JSON.stringify(old));
  });
  await page.locator("#mission-load").click();
  await expect(page.locator("#mission-status")).toContainText("Mission loaded");
  await playing(page, "amelia");
  expect(errors, errors.join("\n")).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("the Switch button opens a wheel that holds focus and gives it back", async ({ page }) => {
    const errors = watchErrors(page);
    await bootCity(page);
    const button = page.locator("#character-switch");
    const wheel = page.locator("#character-wheel");
    const slot = (id: string) => wheel.locator(`[data-character="${id}"]`);
    await button.focus();
    await button.tap();
    await expect(wheel).toBeVisible();
    await expect(slot("rui")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(slot("amelia")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(slot("ines")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(slot("rui")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(wheel).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page.locator("#game")).toHaveAttribute("data-screen", "play");

    await button.tap();
    await slot("ines").tap();
    await expect(wheel).toBeHidden();
    await playing(page, "ines");
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
