import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";

interface InteriorAnchor {
  readonly id: string;
  readonly name: string;
  readonly entrance: { readonly x: number; readonly y: number; readonly z: number };
  readonly entranceHeading: number;
  readonly exit: { readonly x: number; readonly y: number; readonly z: number };
  readonly exitHeading: number;
  readonly groundY: number;
}

interface InteriorsQA {
  readonly snapshot: {
    readonly state: string;
    readonly id: string | null;
    readonly busy: boolean;
    readonly active: boolean;
    readonly liftT: number;
    readonly floorY: number | null;
  };
  anchor(id: string): InteriorAnchor | undefined;
  prompt(position: {
    x: number;
    y: number;
    z: number;
  }): { action: string; id: string; key: string; text: string } | undefined;
  interact(position: { x: number; y: number; z: number }, heading: number): boolean;
  leave(): void;
  groundHeight(x: number, z: number): number | undefined;
}

interface QA {
  teleport(
    x: number,
    z: number,
    heading?: number,
    drive?: boolean,
  ): Promise<{ x: number; z: number; heading: number; snapped: boolean }>;
  readonly player: {
    readonly state: {
      readonly position: { readonly x: number; readonly y: number; readonly z: number };
      readonly heading: number;
    };
  };
  readonly interiors?: InteriorsQA;
}

const JERONIMOS = { x: -6086.1, z: 1071.2 };
const CASTELO = { x: 263.6, z: -693.6 };
// geoToLocal(38.71211, -9.1394), the mapped Elevador de Santa Justa.
const SANTA_JUSTA = { x: -252.26, z: -499.06 };

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

async function playerPosition(page: Page) {
  return page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    const p = qa.player.state.position;
    return { x: p.x, y: p.y, z: p.z };
  });
}

async function promptAction(page: Page) {
  return page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    return qa.interiors?.prompt(qa.player.state.position)?.action ?? null;
  });
}

async function gotoEntrance(page: Page, id: string, centre: { x: number; z: number }) {
  await page.evaluate(({ x, z }) => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    return qa.teleport(x, z);
  }, centre);
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
          return Boolean(qa.interiors?.anchor(id));
        }, id),
      { timeout: 60_000 },
    )
    .toBe(true);
  const anchor = await page.evaluate((id) => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    return qa.interiors?.anchor(id);
  }, id);
  expect(anchor).toBeTruthy();
  await page.evaluate((a) => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    return qa.teleport(a!.entrance.x, a!.entrance.z, a!.entranceHeading);
  }, anchor);
  await expect.poll(() => promptAction(page), { timeout: 20_000 }).not.toBeNull();
  return anchor!;
}

async function holdUntil(page: Page, key: string, check: () => Promise<boolean>, timeout = 20_000) {
  await page.keyboard.down(key);
  try {
    await expect.poll(check, { timeout }).toBe(true);
  } finally {
    await page.keyboard.up(key);
  }
}

async function playerY(page: Page) {
  return page.evaluate(() =>
    Number(document.querySelector<HTMLElement>("#game")?.dataset.playerY ?? 0),
  );
}

test("enters Jerónimos and the castle, rides Santa Justa, and leaves with no console errors", async ({
  page,
}) => {
  test.skip(!hasCity, "Requires local city tiles");
  test.setTimeout(420_000);
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 800, height: 450 });
  await bootGame(page, "/?world=lisbon");
  const game = page.locator("#game");
  await expect(game).toHaveAttribute("data-world", "real");

  // Jerónimos: through the portal, walk the nave, walk back and leave.
  const jeronimosAnchor = await gotoEntrance(page, "jeronimos", JERONIMOS);
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-interior", "inside", { timeout: 20_000 });
  await expect(game).toHaveAttribute("data-interior-id", "jeronimos");
  await expect.poll(() => playerY(page), { timeout: 10_000 }).toBeGreaterThan(100);
  await expect(game).toHaveAttribute("data-grounded", "true");
  const jeronimosStart = await playerPosition(page);
  await holdUntil(page, "KeyW", async () => {
    const now = await playerPosition(page);
    return Math.hypot(now.x - jeronimosStart.x, now.z - jeronimosStart.z) > 0.8;
  });
  const jeronimosMoved = await playerPosition(page);
  expect(
    Math.hypot(jeronimosMoved.x - jeronimosStart.x, jeronimosMoved.z - jeronimosStart.z),
  ).toBeGreaterThan(0.8);
  expect(jeronimosMoved.y).toBeGreaterThan(100);
  await expect(game).toHaveAttribute("data-grounded", "true");
  await holdUntil(page, "KeyS", async () => (await promptAction(page)) === "exit");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-interior", "outside", { timeout: 20_000 });
  await expect.poll(() => playerY(page), { timeout: 10_000 }).toBeLessThan(60);
  const jeronimosExit = await playerPosition(page);
  expect(
    Math.hypot(
      jeronimosExit.x - jeronimosAnchor.entrance.x,
      jeronimosExit.z - jeronimosAnchor.entrance.z,
    ),
  ).toBeLessThan(4);

  // Castle: through the keep door, walk the room, walk back and leave.
  const casteloAnchor = await gotoEntrance(page, "castelo", CASTELO);
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-interior", "inside", { timeout: 20_000 });
  await expect(game).toHaveAttribute("data-interior-id", "castelo");
  await expect.poll(() => playerY(page), { timeout: 10_000 }).toBeGreaterThan(200);
  await expect(game).toHaveAttribute("data-grounded", "true");
  const casteloStart = await playerPosition(page);
  await holdUntil(page, "KeyW", async () => {
    const now = await playerPosition(page);
    return Math.hypot(now.x - casteloStart.x, now.z - casteloStart.z) > 0.8;
  });
  const casteloMoved = await playerPosition(page);
  expect(
    Math.hypot(casteloMoved.x - casteloStart.x, casteloMoved.z - casteloStart.z),
  ).toBeGreaterThan(0.8);
  expect(casteloMoved.y).toBeGreaterThan(200);
  await expect(game).toHaveAttribute("data-grounded", "true");
  await holdUntil(page, "KeyS", async () => (await promptAction(page)) === "exit");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-interior", "outside", { timeout: 20_000 });
  await expect.poll(() => playerY(page), { timeout: 10_000 }).toBeLessThan(150);
  const casteloExit = await playerPosition(page);
  expect(
    Math.hypot(casteloExit.x - casteloAnchor.entrance.x, casteloExit.z - casteloAnchor.entrance.z),
  ).toBeLessThan(4);

  // Santa Justa: ride the cabin to the upper walkway, walk it, ride back down.
  const santaAnchor = await gotoEntrance(page, "santa-justa", SANTA_JUSTA);
  expect(await promptAction(page)).toBe("ride-up");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-interior", "lift-riding", { timeout: 20_000 });
  await expect(game).toHaveAttribute("data-interior", "lift-top", { timeout: 40_000 });
  await expect.poll(() => playerY(page), { timeout: 10_000 }).toBeGreaterThan(45);
  await expect(game).toHaveAttribute("data-grounded", "true");
  const liftStart = await playerPosition(page);
  await holdUntil(page, "KeyD", async () => {
    const now = await playerPosition(page);
    return Math.hypot(now.x - liftStart.x, now.z - liftStart.z) > 0.8;
  });
  const liftMoved = await playerPosition(page);
  expect(Math.hypot(liftMoved.x - liftStart.x, liftMoved.z - liftStart.z)).toBeGreaterThan(0.8);
  expect(liftMoved.y).toBeGreaterThan(45);
  await expect(game).toHaveAttribute("data-grounded", "true");
  await expect.poll(() => promptAction(page), { timeout: 20_000 }).toBe("ride-down");
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-interior", "lift-returning", { timeout: 20_000 });
  await expect(game).toHaveAttribute("data-interior", "outside", { timeout: 40_000 });
  await expect.poll(() => playerY(page), { timeout: 10_000 }).toBeLessThan(40);
  const liftExit = await playerPosition(page);
  expect(
    Math.hypot(liftExit.x - santaAnchor.entrance.x, liftExit.z - santaAnchor.entrance.z),
  ).toBeLessThan(4);

  expect(errors).toEqual([]);
});
