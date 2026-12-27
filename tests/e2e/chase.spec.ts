import { expect, test } from "@playwright/test";
import { hasCity } from "./support/city";
import { watchErrors } from "./support/game";

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
interface Car {
  readonly id: string;
  readonly type: string;
  readonly position: Point;
  readonly heading: number;
  readonly speedMps: number;
  readonly policeMode?: string;
}
interface ChaseQA {
  readonly trafficVehicles: readonly Car[];
  readonly officers: readonly { readonly id: string; readonly unitId: string }[];
  readonly police?: { readonly level: number; readonly units: readonly { readonly id: string }[] };
  readonly car?: { readonly id: string };
  readonly money: number;
  teleport(x: number, z: number, heading?: number, drive?: boolean): Promise<unknown>;
  crime(severity: number): number;
  addMoney(amount: number): number;
}
type Held = Window & { __lisboaQA: ChaseQA; __oscillators: OscillatorNode[] };

/** Records oscillator pitches, so the siren can be heard without speakers. */
const listen = () => {
  const holder = window as unknown as Held;
  holder.__oscillators = [];
  const create = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function (this: AudioContext) {
    const oscillator = create.call(this);
    holder.__oscillators.push(oscillator);
    return oscillator;
  };
};

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(600_000);

test("takes an occupied car, is chased with the siren on and arrested by officers on foot", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.addInitScript(listen);
  await page.setViewportSize({ width: 800, height: 450 });
  await page.goto("/?world=lisbon&qa=1&gfx=low&hour=16&spot=arch");
  const game = page.locator("#game");
  await expect(game).toHaveAttribute("data-state", "ready", { timeout: 180_000 });
  await expect(game).toHaveAttribute("data-traffic", /^[1-9]/, { timeout: 120_000 });
  await page.mouse.click(400, 225);
  await page.evaluate(() => {
    (window as unknown as Held).__lisboaQA.addMoney(300);
    document.getElementById("sound-toggle")!.click();
  });

  let taken = false;
  for (let attempt = 0; attempt < 40 && !taken; attempt++) {
    const staged = await page.evaluate(async () => {
      const qa = (window as unknown as Held).__lisboaQA;
      const car = qa.trafficVehicles
        .filter(({ type, speedMps }) => speedMps < 6 && type !== "bus" && type !== "police")
        .sort((a, b) => a.speedMps - b.speedMps)[0];
      if (!car) return false;
      await qa.teleport(
        car.position.x + Math.cos(car.heading) * 2.2,
        car.position.z - Math.sin(car.heading) * 2.2,
        car.heading,
      );
      return true;
    });
    if (staged) await page.keyboard.press("KeyE", { delay: 120 });
    await page.waitForTimeout(900);
    taken = (await game.getAttribute("data-mode")) === "vehicle";
  }
  expect(taken, "could not take an occupied traffic car").toBe(true);
  const stolen = await page.evaluate(() => (window as unknown as Held).__lisboaQA.car?.id);
  expect(stolen).toMatch(/^traffic-/);

  await page.evaluate(() => (window as unknown as Held).__lisboaQA.crime(0.34));
  await expect(game).toHaveAttribute("data-wanted", /^[2-5]$/, { timeout: 20_000 });
  await expect
    .poll(
      () => page.evaluate(() => (window as unknown as Held).__lisboaQA.police?.units.length ?? 0),
      { timeout: 180_000 },
    )
    .toBeGreaterThan(0);

  await page.keyboard.press("KeyE", { delay: 120 });
  await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 30_000 });
  await expect(game).toHaveAttribute("data-officers", /^[1-9]/, { timeout: 180_000 });
  const crews = await page.evaluate(() => {
    const { trafficVehicles, officers } = (window as unknown as Held).__lisboaQA;
    const units = new Set(
      trafficVehicles.filter(({ type }) => type === "police").map(({ id }) => id),
    );
    return officers.map(({ unitId }) => units.has(unitId));
  });
  expect(crews.length).toBeGreaterThan(0);
  expect(crews).not.toContain(false);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const pitches = (window as unknown as Held).__oscillators.map(
            ({ frequency }) => frequency.value,
          );
          return [510, 0.9].every((pitch) => pitches.some((p) => Math.abs(p - pitch) < 0.01));
        }),
      { timeout: 60_000 },
    )
    .toBe(true);
  await test.info().attach("officers.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  const money = () => page.evaluate(() => (window as unknown as Held).__lisboaQA.money);
  const before = await money();
  await expect(game).toHaveAttribute("data-outcome", "detained", { timeout: 240_000 });
  await expect(page.locator(".outcome-card")).toContainText("Detained");
  await expect(game).toHaveAttribute("data-wanted", "0", { timeout: 60_000 });
  await expect(game).toHaveAttribute("data-officers", "0", { timeout: 60_000 });
  await expect(game).toHaveAttribute("data-mode", "on-foot");
  expect(await money()).toBeLessThan(before);
  await test.info().attach("detained.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  expect(errors, errors.join("\n")).toEqual([]);
});
