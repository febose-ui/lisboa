import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

interface TransitQa {
  teleport(
    x: number,
    z: number,
    heading?: number,
    drive?: boolean,
  ): Promise<{ x: number; z: number; heading: number; snapped: boolean }>;
  height(x: number, z: number): number | undefined;
  readonly transit?: {
    readonly offer?: string;
    readonly ride?: {
      readonly label: string;
      readonly nextStop?: string;
      readonly canAlight: boolean;
      readonly x: number;
      readonly z: number;
    };
  };
}

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

// The mapped Elevador do Lavra track (OSM way/1378960265), from its lower
// halt at Largo da Anunciada up to Rua Câmara Pestana.
const LOWER = { x: -461.45, z: -1135.19, name: "Lavra - Largo da Anunciada" };
const UPPER = { x: -318.3, z: -1224.28, name: "Lavra - Rua Câmara Pestana" };

async function teleport(page: Page, x: number, z: number) {
  return page.evaluate(
    ([tx, tz]) =>
      (window as unknown as { __lisboaQA: TransitQa }).__lisboaQA.teleport(
        tx as number,
        tz as number,
      ),
    [x, z] as const,
  );
}

/** The crew's transit QA view: what the player could board or is riding. */
async function transitState(page: Page) {
  return page.evaluate(() => {
    const transit = (window as unknown as { __lisboaQA: TransitQa }).__lisboaQA.transit;
    return {
      offer: transit?.offer,
      ride: transit?.ride
        ? {
            label: transit.ride.label,
            nextStop: transit.ride.nextStop,
            canAlight: transit.ride.canAlight,
            x: transit.ride.x,
            z: transit.ride.z,
          }
        : undefined,
    };
  });
}

test("boards the real Lavra funicular at Largo da Anunciada, climbs and alights at Rua Câmara Pestana", async ({
  page,
}) => {
  test.skip(!hasCity, "Requires local Lisbon tiles (npm run build:lisbon)");
  test.setTimeout(360_000);
  const errors = watchErrors(page);
  await bootGame(page, "/?world=lisbon");
  await dismissOnboarding(page);
  const game = page.locator("#game");
  const controls = page.locator("#controls");
  await expect(game).toHaveAttribute("data-world", "real");
  // Stream the hill, then check the mapped alignment climbs the real slope.
  await teleport(page, LOWER.x, LOWER.z);
  const heights = await page.evaluate(
    ([lower, upper]) => {
      const qa = (window as unknown as { __lisboaQA: TransitQa }).__lisboaQA;
      return { lower: qa.height(lower[0], lower[1]), upper: qa.height(upper[0], upper[1]) };
    },
    [
      [LOWER.x, LOWER.z],
      [UPPER.x, UPPER.z],
    ] as const,
  );
  expect(heights.lower).not.toBeUndefined();
  expect(heights.upper).not.toBeUndefined();
  expect(heights.upper! - heights.lower!).toBeGreaterThan(15);
  // Stand beside the lower halt and wait for the car waiting there.
  await teleport(page, LOWER.x + 2.2, LOWER.z + 2.2);
  await expect
    .poll(
      async () => {
        const state = await transitState(page);
        if (!state.ride) return state.offer ?? null;
        return state.ride.canAlight && state.ride.nextStop === LOWER.name ? "at-lower" : null;
      },
      { timeout: 170_000 },
    )
    .toBe(`Elevador do Lavra to ${UPPER.name}`);
  await expect(controls).toHaveAttribute(
    "data-hint",
    `F board Elevador do Lavra to ${UPPER.name} · WASD walk`,
  );
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "transit", { timeout: 10_000 });
  await expect(controls).toHaveAttribute("data-hint", /Elevador do Lavra/);
  // Ride to the top: wait until the car stands at Rua Câmara Pestana.
  await expect
    .poll(
      async () => {
        const ride = (await transitState(page)).ride;
        if (!ride || !ride.canAlight || ride.nextStop !== UPPER.name) return null;
        return Math.hypot(ride.x - UPPER.x, ride.z - UPPER.z);
      },
      { timeout: 170_000 },
    )
    .toBeLessThan(3);
  await expect(controls).toHaveAttribute(
    "data-hint",
    `Elevador do Lavra · F get off at ${UPPER.name}`,
  );
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 10_000 });
  const stood = await page.evaluate(() => {
    const p = (
      window as unknown as {
        __lisboaQA: { player: { state: { position: { x: number; y: number; z: number } } } };
      }
    ).__lisboaQA.player.state.position;
    return { x: p.x, y: p.y, z: p.z };
  });
  expect(Math.hypot(stood.x - UPPER.x, stood.z - UPPER.z)).toBeLessThan(12);
  // Stepped off on the pavement beside the upper halt, on the hill itself.
  expect(stood.y).toBeGreaterThan(heights.lower! + 10);
  // The same car waits at the upper halt: board it and ride back down.
  await expect
    .poll(async () => (await transitState(page)).offer ?? null, { timeout: 15_000 })
    .toBe(`Elevador do Lavra to ${LOWER.name}`);
  await expect(controls).toHaveAttribute(
    "data-hint",
    `F board Elevador do Lavra to ${LOWER.name} · WASD walk`,
  );
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "transit", { timeout: 10_000 });
  await expect
    .poll(
      async () => {
        const ride = (await transitState(page)).ride;
        if (!ride || !ride.canAlight || ride.nextStop !== LOWER.name) return null;
        return Math.hypot(ride.x - LOWER.x, ride.z - LOWER.z);
      },
      { timeout: 170_000 },
    )
    .toBeLessThan(3);
  await page.keyboard.press("KeyF");
  await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 10_000 });
  const back = await page.evaluate(() => {
    const p = (
      window as unknown as {
        __lisboaQA: { player: { state: { position: { x: number; y: number; z: number } } } };
      }
    ).__lisboaQA.player.state.position;
    return { x: p.x, y: p.y, z: p.z };
  });
  expect(Math.hypot(back.x - LOWER.x, back.z - LOWER.z)).toBeLessThan(12);
  expect(back.y).toBeLessThan(heights.lower! + 6);
  expect(errors).toEqual([]);
});
