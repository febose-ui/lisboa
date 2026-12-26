import { expect, test } from "@playwright/test";
import { bootCity, frames, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

type Point = { x: number; z: number };

interface TransitQA {
  advanceTransit(line: string, stop: string): Promise<{ position: Point; heading: number }>;
  teleport(x: number, z: number, heading: number): Promise<unknown>;
  transit: {
    offer?: string;
    ride?: { label: string; speed: number; canAlight: boolean };
  };
  player: { position: Point };
}

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(300_000);

test("boards Lavra at Anunciada, travels uphill and steps onto Rua Câmara Pestana", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const game = page.locator("#game");
  await page.evaluate(async () => {
    const qa = (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA;
    const { position, heading } = await qa.advanceTransit("lavra", "anunciada");
    await qa.teleport(
      position.x - Math.cos(heading) * 2.5,
      position.z + Math.sin(heading) * 2.5,
      heading,
    );
    await qa.advanceTransit("lavra", "anunciada");
  });
  const status = () =>
    page.evaluate(() => (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.transit);
  await expect.poll(async () => (await status()).offer).toContain("Lavra");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "transit");
  await expect
    .poll(async () => (await status()).ride?.speed, { timeout: 30_000 })
    .toBeGreaterThan(0.5);
  const stop = await page.evaluate(async () => {
    const qa = (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA;
    return (await qa.advanceTransit("lavra", "camara-pestana")).position;
  });
  await expect.poll(async () => (await status()).ride?.canAlight).toBe(true);
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "on-foot");
  await frames(page, 6);
  const end = await page.evaluate(
    () => (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.player.position,
  );
  const distance = Math.hypot(stop.x - end.x, stop.z - end.z);
  expect(distance).toBeGreaterThan(1.1);
  expect(distance).toBeLessThan(8);
  expect(errors).toEqual([]);
});
