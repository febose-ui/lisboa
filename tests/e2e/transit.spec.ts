import { expect, test, type Page } from "@playwright/test";
import { bootCity, frames, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

type Point = { x: number; z: number };

interface TransitQA {
  advanceTransit(line: string, stop: string): Promise<{ position: Point; heading: number }>;
  teleport(x: number, z: number, heading: number): Promise<unknown>;
  height(x: number, z: number): number | undefined;
  transit: {
    offer?: string;
    ride?: { label: string; speed: number; canAlight: boolean; driving?: boolean };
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

type Standing = Point & { y: number };

const qa = (page: Page) => ({
  height: ({ x, z }: Point) =>
    page.evaluate(
      ([px, pz]) =>
        (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.height(px!, pz!) ?? null,
      [x, z],
    ),
  advance: (line: string, stop: string) =>
    page.evaluate(
      ([key, id]) =>
        (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.advanceTransit(key!, id!),
      [line, stop],
    ),
  teleport: ({ x, z }: Point, heading: number) =>
    page.evaluate(
      ([px, pz, yaw]) =>
        (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.teleport(px!, pz!, yaw!),
      [x, z, heading],
    ),
  transit: () =>
    page.evaluate(() => (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.transit),
  player: () =>
    page.evaluate(
      () => (window as unknown as { __lisboaQA: TransitQA }).__lisboaQA.player.position as Standing,
    ),
});

/** Presses F at the open doors and checks that the passenger stands in the street outside. */
async function alight(page: Page, stop: Point) {
  await page.keyboard.press("KeyF");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot");
  await frames(page, 6);
  const at = await qa(page).player();
  const ground = await qa(page).height(at);
  expect(ground).not.toBeNull();
  // Graded streets stand at most 2.7 m over the terrain.
  expect(at.y).toBeGreaterThan(ground! - 0.05);
  expect(at.y).toBeLessThan(ground! + 2.8);
  expect(Math.hypot(at.x - stop.x, at.z - stop.z)).toBeLessThan(8);
  return at;
}

test("climbs the real Lavra slope, says where it goes and rides back down", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const game = page.locator("#game");
  const controls = page.locator("#controls");
  const { advance, teleport, transit } = qa(page);
  const lower = await advance("lavra", "anunciada");
  await teleport(
    {
      x: lower.position.x - Math.cos(lower.heading) * 2.5,
      z: lower.position.z + Math.sin(lower.heading) * 2.5,
    },
    lower.heading,
  );
  await advance("lavra", "anunciada");
  await expect(controls).toContainText("F board Elevador do Lavra → Rua Câmara Pestana");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "transit");
  const top = await advance("lavra", "camara-pestana");
  await expect.poll(async () => (await transit()).ride?.canAlight).toBe(true);
  await expect(controls).toContainText("Elevador do Lavra · F get off at Rua Câmara Pestana");
  const up = await alight(page, top.position);

  // The same car waits there to go back down.
  await advance("lavra", "camara-pestana");
  await expect(controls).toContainText("F board Elevador do Lavra → Largo da Anunciada");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "transit");
  const bottom = await advance("lavra", "anunciada");
  await expect.poll(async () => (await transit()).ride?.canAlight).toBe(true);
  const down = await alight(page, bottom.position);
  expect(up.y - down.y).toBeGreaterThan(15);
  expect(errors).toEqual([]);
});

test("rides the Bica down the hill and steps onto Rua de São Paulo", async ({ page }) => {
  const errors = watchErrors(page);
  await bootCity(page, "&spot=bica");
  const game = page.locator("#game");
  await expect(page.locator("#controls")).toContainText("F board Bica");
  const start = await qa(page).player();
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "transit");
  await page.waitForFunction(
    () => {
      const { bicaDoors, bicaDistance } = document.querySelector<HTMLElement>("#game")!.dataset;
      return bicaDoors === "open" && Number(bicaDistance) > 200;
    },
    undefined,
    { timeout: 240_000 },
  );
  const [x, z] = (await game.getAttribute("data-position"))!.split(",").map(Number);
  const end = await alight(page, { x: x!, z: z! });
  expect(start.y - end.y).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test("drives the 28E from the cab, hands it back and steps off at the next stop", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const controls = page.locator("#controls");
  const { advance, teleport, transit } = qa(page);
  const stop = await advance("tram-28e", "calhariz");
  await teleport(
    {
      x: stop.position.x + Math.cos(stop.heading) * 6.3,
      z: stop.position.z - Math.sin(stop.heading) * 6.3,
    },
    stop.heading,
  );
  await advance("tram-28e", "calhariz");
  await expect.poll(async () => (await transit()).offer).toContain("Tram 28E");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await transit()).ride?.label).toBe("Tram 28E");
  await page.keyboard.press("KeyG");
  await expect.poll(async () => (await transit()).ride?.driving).toBe(true);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await transit()).ride?.speed, { timeout: 40_000 })
    .toBeGreaterThan(1);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("KeyS");
  await expect.poll(async () => (await transit()).ride?.speed, { timeout: 40_000 }).toBe(0);
  await page.keyboard.up("KeyS");
  await page.keyboard.press("KeyG");
  await expect.poll(async () => (await transit()).ride?.driving).toBe(false);
  const next = await advance("tram-28e", "camoes");
  await expect.poll(async () => (await transit()).ride?.canAlight).toBe(true);
  await expect(controls).toContainText("Tram 28E · F get off");
  await alight(page, next.position);
  expect(errors).toEqual([]);
});
