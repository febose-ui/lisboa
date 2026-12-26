import { expect, test } from "@playwright/test";
import { bootCity, frames, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

interface VisitQA {
  teleport(x: number, z: number, yaw?: number): Promise<unknown>;
  player: { position: { x: number; y: number; z: number } };
  visit: {
    anchors: {
      id: string;
      entrance: { x: number; y: number; z: number };
      entranceHeading: number;
    }[];
    prompt?: { action: string };
    state: string;
  };
}

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(480_000);

for (const [id, x, z] of [
  ["santa-justa", -219, -489],
  ["castelo", 320, -584],
  ["jeronimos", -6052, 1180],
] as const) {
  test(`visits ${id} on foot and returns to the street`, async ({ page }) => {
    const errors = watchErrors(page);
    await bootCity(page);
    await page.evaluate(
      ([x, z]) => (window as unknown as { __lisboaQA: VisitQA }).__lisboaQA.teleport(x, z),
      [x, z] as const,
    );
    await frames(page, 10);
    const door = await page.evaluate(async (id) => {
      const qa = (window as unknown as { __lisboaQA: VisitQA }).__lisboaQA;
      const anchor = qa.visit.anchors.find((a) => a.id === id)!;
      await qa.teleport(anchor.entrance.x, anchor.entrance.z, anchor.entranceHeading);
      return anchor.entrance;
    }, id);
    const status = () =>
      page.evaluate(() => {
        const qa = (window as unknown as { __lisboaQA: VisitQA }).__lisboaQA;
        return { action: qa.visit.prompt?.action, ...qa.player.position };
      });
    const lift = id === "santa-justa";
    const game = page.locator("#game");
    await expect
      .poll(async () => (await status()).action, { timeout: 30_000 })
      .toBe(lift ? "ride-up" : "enter");
    await page.keyboard.press("KeyF");
    if (lift) await expect(game).toHaveAttribute("data-visit", "lift-riding");
    await expect(game).toHaveAttribute("data-visit", lift ? "lift-top" : "inside", {
      timeout: 120_000,
    });
    await frames(page, 6);
    const start = await status();
    expect(start.y - door.y).toBeGreaterThan(lift ? 25 : 150);
    await page.keyboard.down("KeyW");
    await frames(page, 10);
    await page.keyboard.up("KeyW");
    await frames(page, 3);
    const moved = await status();
    expect(Math.hypot(moved.x - start.x, moved.z - start.z)).toBeGreaterThan(0.25);
    expect(Math.abs(moved.y - start.y)).toBeLessThan(0.5);
    if (!lift) await page.keyboard.down("KeyS");
    try {
      await expect
        .poll(async () => (await status()).action, { timeout: 45_000 })
        .toBe(lift ? "ride-down" : "exit");
    } finally {
      if (!lift) await page.keyboard.up("KeyS");
    }
    await page.keyboard.press("KeyF");
    await expect(game).toHaveAttribute("data-visit", "outside", { timeout: 120_000 });
    await frames(page, 5);
    const end = await status();
    expect(Math.hypot(end.x - door.x, end.y - door.y, end.z - door.z)).toBeLessThan(2.5);
    expect(errors).toEqual([]);
  });
}
