import { expect, test } from "@playwright/test";
import { bootCity, frames, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(300_000);

interface TravelQA {
  teleport(x: number, z: number): Promise<unknown>;
  car: { x: number; y: number; z: number; contacts: number };
  recoveries: number;
  streaming: { pendingFrames: number };
}

test("keeps the parked hatchback at the square across two distant walking arrivals", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const parked = await page.evaluate(
    () => (window as unknown as { __lisboaQA: TravelQA }).__lisboaQA.car,
  );
  expect(parked.contacts).toBe(4);
  for (const [x, z] of [
    [634, -6446],
    [-11, 34],
  ] as const) {
    const result = await page.evaluate(
      async ([x, z]) => {
        const qa = (window as unknown as { __lisboaQA: TravelQA }).__lisboaQA;
        await qa.teleport(x, z);
        return { car: qa.car, pending: qa.streaming.pendingFrames };
      },
      [x, z] as const,
    );
    expect(result.pending).toBe(0);
    expect(Math.abs(result.car.y - parked.y)).toBeLessThan(0.2);
    await frames(page, 7);
  }
  const end = await page.evaluate(() => {
    const { car, recoveries } = (window as unknown as { __lisboaQA: TravelQA }).__lisboaQA;
    return { car, recoveries };
  });
  expect(end.recoveries).toBe(0);
  expect(end.car.contacts).toBe(4);
  expect(Math.hypot(end.car.x - parked.x, end.car.z - parked.z)).toBeLessThan(0.2);
  await page.keyboard.press("KeyE");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
  expect(errors).toEqual([]);
});
