import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, settleAttribute, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

interface CharacterSnapshot {
  readonly activeId: string;
  readonly characters: readonly {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly heading: number;
    readonly vehicleId: string | null;
    readonly inVehicle: boolean;
  }[];
}

async function dismissOnboarding(page: Page): Promise<void> {
  const onboarding = page.locator(".onboarding");
  if (await onboarding.isVisible().catch(() => false)) {
    await page.locator('.onboarding [data-action="dismiss"]').click();
    await expect(onboarding).toBeHidden();
  }
}

async function tapTab(page: Page): Promise<void> {
  // Sending down and up in one task keeps the tap under the wheel-hold
  // threshold even when slow frames delay separate Playwright key events.
  await page.evaluate(() => {
    const down = new KeyboardEvent("keydown", {
      code: "Tab",
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    const up = new KeyboardEvent("keyup", {
      code: "Tab",
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(down);
    window.dispatchEvent(up);
  });
}

async function blur(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function snapshot(page: Page): Promise<CharacterSnapshot> {
  await settleAttribute(page, "characterStates", { frames: 2, ms: 300 });
  return page.evaluate(() => {
    const raw = document.querySelector<HTMLElement>("#game")?.dataset.characterStates;
    return JSON.parse(raw ?? "{}") as CharacterSnapshot;
  });
}

function stateOf(snap: CharacterSnapshot, id: string) {
  return snap.characters.find((character) => character.id === id)!;
}

test("switches characters with Tab, keeps each position and resumes the car", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page, "/?world=fixture");
  await dismissOnboarding(page);

  const hud = page.locator("#character-hud");
  await expect(hud).toBeVisible();
  await expect(hud).toContainText("Rui");
  await expect(page.locator("#game")).toHaveAttribute("data-character", "rui");
  await expect(page.locator("#game")).toHaveAttribute("data-character-count", "3");

  // Walk Rui away from the spawn so his own position is distinct.
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(150);
  const before = await snapshot(page);
  const ruiStart = stateOf(before, "rui");
  const ameliaStart = stateOf(before, "amelia");
  expect(Math.hypot(ruiStart.x - ameliaStart.x, ruiStart.z - ameliaStart.z)).toBeGreaterThan(1);

  // A quick Tab tap cycles to the next character.
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "amelia");
  await expect(hud).toContainText("Amélia");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot");
  const afterSwitch = await snapshot(page);
  expect(stateOf(afterSwitch, "rui").x).toBeCloseTo(ruiStart.x, 1);
  expect(stateOf(afterSwitch, "rui").z).toBeCloseTo(ruiStart.z, 1);
  expect(stateOf(afterSwitch, "amelia").x).toBeCloseTo(ameliaStart.x, 1);
  expect(stateOf(afterSwitch, "amelia").z).toBeCloseTo(ameliaStart.z, 1);

  // Holding Tab opens the wheel and pauses the simulation.
  await page.keyboard.down("Tab");
  const wheel = page.locator("#character-wheel");
  await expect(wheel).toBeVisible();
  await expect(page.locator("#game")).toHaveAttribute("data-wheel", "open");
  const pausedFrame = Number(await page.locator("#game").getAttribute("data-frame"));
  await page.waitForTimeout(350);
  expect(Number(await page.locator("#game").getAttribute("data-frame"))).toBe(pausedFrame);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.up("Tab");
  await expect(wheel).toBeHidden();
  await expect(page.locator("#game")).toHaveAttribute("data-character", "ines");
  await expect(hud).toContainText("Inês");

  // Tapping Tab from Inês wraps back to Rui at his own position.
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "rui");
  const back = await snapshot(page);
  expect(stateOf(back, "rui").x).toBeCloseTo(ruiStart.x, 1);
  expect(stateOf(back, "rui").z).toBeCloseTo(ruiStart.z, 1);

  // Enter the car, drive, switch away and come back to the same car.
  await page.keyboard.press("KeyE");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "vehicle");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  await blur(page);
  const beforeBrake = Number(await page.locator("#game").getAttribute("data-frame"));
  await page.keyboard.down("Space");
  await page.waitForFunction(
    (frame) => Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0) > frame + 2,
    beforeBrake,
    { timeout: 10_000 },
  );
  await page.keyboard.up("Space");
  await page.waitForTimeout(150);
  const driving = await snapshot(page);
  const ruiDriving = stateOf(driving, "rui");
  expect(ruiDriving.inVehicle).toBe(true);
  expect(ruiDriving.vehicleId).toBe("prototype-car");

  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "amelia");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot");
  const parked = await snapshot(page);
  expect(stateOf(parked, "rui").inVehicle).toBe(true);
  expect(stateOf(parked, "rui").x).toBeCloseTo(ruiDriving.x, 1);
  expect(stateOf(parked, "rui").z).toBeCloseTo(ruiDriving.z, 1);

  // Amélia -> Inês -> Rui; Rui is back behind the wheel.
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "ines");
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "rui");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "vehicle");
  const resumed = await snapshot(page);
  expect(stateOf(resumed, "rui").inVehicle).toBe(true);
  expect(stateOf(resumed, "rui").x).toBeCloseTo(ruiDriving.x, 1);
  expect(stateOf(resumed, "rui").z).toBeCloseTo(ruiDriving.z, 1);

  await page.keyboard.press("KeyE");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot");
  expect(errors).toEqual([]);
});

test("real Lisbon: switches characters, keeps the car and saves/loads them", async ({ page }) => {
  test.skip(!hasCity, "Requires local city tiles");
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await bootGame(page, "/?world=lisbon&spot=plaza");
  await dismissOnboarding(page);
  await expect(page.locator("#game")).toHaveAttribute("data-world", "real");
  await expect(page.locator("#character-hud")).toContainText("Rui");

  await page.keyboard.down("KeyW");
  await page.waitForTimeout(600);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(200);
  const start = await snapshot(page);
  const ruiStart = stateOf(start, "rui");

  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "amelia");
  await expect(page.locator("#character-hud")).toContainText("Amélia");
  const switched = await snapshot(page);
  expect(stateOf(switched, "rui").x).toBeCloseTo(ruiStart.x, 1);
  expect(stateOf(switched, "rui").z).toBeCloseTo(ruiStart.z, 1);

  // Amélia walks on her own, then the mission save button stores both characters.
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(200);
  const ameliaWalked = stateOf(await snapshot(page), "amelia");
  expect(Math.hypot(ameliaWalked.x - ruiStart.x, ameliaWalked.z - ruiStart.z)).toBeGreaterThan(0.5);
  await page.locator("#mission-panel summary").click();
  await page.locator("#mission-save").click();
  const saved = await page.evaluate(() => localStorage.getItem("lisboa-gameplay-v1"));
  expect(saved).toContain('"characters"');
  const savedCharacters = JSON.parse(saved ?? "{}").characters as CharacterSnapshot;
  expect(savedCharacters.activeId).toBe("amelia");
  expect(savedCharacters.characters).toHaveLength(3);

  // Switch away and load: Amélia is active again at her saved spot.
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "ines");
  await page.locator("#mission-load").click();
  await expect(page.locator("#game")).toHaveAttribute("data-character", "amelia");
  const loaded = await snapshot(page);
  expect(stateOf(loaded, "amelia").x).toBeCloseTo(ameliaWalked.x, 1);
  expect(stateOf(loaded, "amelia").z).toBeCloseTo(ameliaWalked.z, 1);
  expect(stateOf(loaded, "rui").x).toBeCloseTo(ruiStart.x, 1);
  expect(stateOf(loaded, "rui").z).toBeCloseTo(ruiStart.z, 1);
  await page.locator("#mission-panel summary").click();

  // Switch back to Rui, take the car, drive and switch away while driving.
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "ines");
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "rui");
  await page.keyboard.press("KeyE");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
  await page.keyboard.down("KeyW");
  await page.waitForFunction(
    () => Number(document.querySelector<HTMLElement>("#game")?.dataset.vehicleSpeed) > 0.5,
    undefined,
    { timeout: 20_000 },
  );
  await page.keyboard.up("KeyW");
  await blur(page);
  await page.keyboard.down("Space");
  await page.waitForFunction(
    () =>
      Math.abs(Number(document.querySelector<HTMLElement>("#game")?.dataset.vehicleSpeed)) < 0.4,
    undefined,
    { timeout: 20_000 },
  );
  await page.keyboard.up("Space");
  const driving = stateOf(await snapshot(page), "rui");
  expect(driving.inVehicle).toBe(true);
  expect(driving.vehicleId).toBe("prototype-car");

  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "amelia");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot");
  const parked = stateOf(await snapshot(page), "rui");
  expect(parked.inVehicle).toBe(true);
  expect(parked.x).toBeCloseTo(driving.x, 1);
  expect(parked.z).toBeCloseTo(driving.z, 1);

  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "ines");
  await tapTab(page);
  await expect(page.locator("#game")).toHaveAttribute("data-character", "rui");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
  const resumed = stateOf(await snapshot(page), "rui");
  expect(resumed.inVehicle).toBe(true);
  expect(resumed.x).toBeCloseTo(driving.x, 1);
  expect(resumed.z).toBeCloseTo(driving.z, 1);
  expect(errors).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("opens the character wheel from the touch button and picks a character", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);
    const button = page.locator("#character-switch");
    await expect(button).toBeVisible();
    await button.tap();
    const wheel = page.locator("#character-wheel");
    await expect(wheel).toBeVisible();
    await page.locator('#character-wheel [data-character="ines"]').tap();
    await expect(wheel).toBeHidden();
    await expect(page.locator("#game")).toHaveAttribute("data-character", "ines");
    await expect(page.locator("#character-hud")).toContainText("Inês");
    expect(errors).toEqual([]);
  });
});
