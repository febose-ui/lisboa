import { expect, test, type Page } from "@playwright/test";
import type { Vec3 } from "../../src/contracts";
import type { GameplaySnapshot } from "../../src/gameplay/runtime";
import { bootCity, hasCity } from "./support/city";
import { watchErrors } from "./support/game";
import { during, holdFrames, installSteps, step, stepUntil } from "./support/steps";

interface PlacesQA {
  readonly mission: GameplaySnapshot;
  readonly places: readonly { id: string; heading: number; door: Vec3 }[];
  readonly interior?: { id: string };
  readonly player: { position: Vec3 };
  readonly hour: number;
  teleport(x: number, z: number, heading?: number): Promise<unknown>;
  addMoney(amount: number): number;
  injure(amount: number): number;
  crime(heat: number): number;
}
type QAWindow = { __lisboaQA: PlacesQA };

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(300_000);

const read = (page: Page) =>
  page.evaluate(() => {
    const { mission, hour, player } = (window as unknown as QAWindow).__lisboaQA;
    return { mission, hour, position: player.position };
  });
async function teleport(page: Page, x: number, z: number, heading = 0) {
  await during(
    page,
    page.evaluate(
      ([x, z, heading]) => (window as unknown as QAWindow).__lisboaQA.teleport(x, z, heading),
      [x, z, heading] as const,
    ),
  );
}
async function approach(page: Page, id: string, x: number, z: number) {
  await teleport(page, x, z);
  await stepUntil(page, `window.__lisboaQA.places.some((place) => place.id === "${id}")`, 60);
  const place = await page.evaluate(
    (id) => (window as unknown as QAWindow).__lisboaQA.places.find((place) => place.id === id)!,
    id,
  );
  const { door, heading } = place;
  await teleport(
    page,
    door.x - Math.sin(heading) * 1.6,
    door.z - Math.cos(heading) * 1.6,
    heading + Math.PI,
  );
  await step(page, 0.3);
  return place;
}
const inside = (id: string) =>
  `window.__lisboaQA.interior?.id === "${id}" && !window.__lisboaQA.fading`;
const outside = "!window.__lisboaQA.interior && !window.__lisboaQA.fading";

test("the café serves a coffee and a job, and shuts its door to the wanted", async ({ page }) => {
  const errors = watchErrors(page);
  await installSteps(page);
  await bootCity(page);
  await holdFrames(page);
  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.addMoney(100));
  const cafe = await approach(page, "cafe-ribeira-velha", -60, -150);
  await expect(page.locator("#controls")).toContainText("F enter Café Ribeira Velha");
  await page.keyboard.press("KeyF");
  await stepUntil(page, inside(cafe.id), 5);

  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.injure(40));
  const before = (await read(page)).mission;
  await page.keyboard.press("Digit1");
  const after = (await read(page)).mission;
  expect(after.health - before.health).toBe(25);
  expect(before.moneyEur - after.moneyEur).toBeCloseTo(1.5);
  await page.keyboard.press("Digit2");
  await step(page, 0.1);
  expect((await read(page)).mission.mission.status).toBe("active");

  // Walking keys do nothing indoors, and F leaves by the same door.
  await page.keyboard.down("KeyW");
  await step(page, 1);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyF");
  await stepUntil(page, outside, 5);
  const { position } = await read(page);
  expect(Math.hypot(position.x - cafe.door.x, position.z - cafe.door.z)).toBeLessThan(2);

  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.crime(0.3));
  await step(page, 0.1);
  await page.keyboard.press("KeyF");
  await step(page, 1);
  expect(await page.evaluate(outside)).toBe(true);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("a night at Casa da Inês heals, clears the search and saves", async ({ page }) => {
  const errors = watchErrors(page);
  await installSteps(page);
  await bootCity(page);
  await holdFrames(page);
  const casa = await approach(page, "casa-ines", 233, -753);
  await page.evaluate(() => {
    const qa = (window as unknown as QAWindow).__lisboaQA;
    qa.crime(0.25);
    qa.injure(30);
  });
  await step(page, 0.1);
  await page.keyboard.press("KeyF");
  await stepUntil(page, inside(casa.id), 5);
  const before = await read(page);
  expect(before.mission.wanted.level).toBeGreaterThan(0);
  await page.keyboard.press("Digit1");
  await stepUntil(page, "Boolean(localStorage.getItem('lisboa-gameplay-v1'))", 5);
  const { mission, hour } = await read(page);
  expect(Math.min(Math.abs(hour - 8), Math.abs(hour - 20))).toBeLessThan(0.2);
  expect((hour - before.hour + 24) % 24).toBeGreaterThanOrEqual(6);
  expect(mission.health).toBe(100);
  expect(mission.wanted.level).toBe(0);
  await stepUntil(page, "!window.__lisboaQA.fading", 5);
  await page.keyboard.press("KeyF");
  await stepUntil(page, outside, 5);
  expect(errors, errors.join("\n")).toEqual([]);
});
