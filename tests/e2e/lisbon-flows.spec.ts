import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));
const hasBica = existsSync(new URL("../../public/lisbon/bica.json", import.meta.url));

interface TransitSnapshot {
  readonly trams: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly speed: number;
    readonly station: string | undefined;
  }[];
  readonly ride:
    | {
        readonly label: string;
        readonly nextStop: string | undefined;
        readonly canAlight: boolean;
        readonly x: number;
        readonly z: number;
      }
    | undefined;
  readonly offer: string | undefined;
}

interface FlowsQA {
  teleport(
    x: number,
    z: number,
    heading?: number,
    drive?: boolean,
  ): Promise<{ x: number; z: number; heading: number; snapped: boolean }>;
  readonly transit?: TransitSnapshot;
  readonly interiors?: {
    anchor(
      id: string,
    ): { entrance: { x: number; y: number; z: number }; entranceHeading: number } | undefined;
    prompt(position: { x: number; y: number; z: number }): { action: string } | undefined;
  };
  readonly player: { readonly state: { readonly position: { x: number; y: number; z: number } } };
}

async function qaTransit(page: Page): Promise<TransitSnapshot | undefined> {
  return page.evaluate(
    () =>
      (window as unknown as { __lisboaQA?: FlowsQA }).__lisboaQA?.transit as
        TransitSnapshot | undefined,
  );
}

async function qaPosition(page: Page) {
  return page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA?: FlowsQA }).__lisboaQA;
    const p = qa?.player.state.position;
    return p ? { x: p.x, y: p.y, z: p.z } : null;
  });
}

test.describe("real Lisbon flows", () => {
  test("weather and time of day selections change the rendered city", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=plaza");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real");
    await expect(game).toHaveAttribute("data-weather", "clear", { timeout: 30_000 });
    const sun = () =>
      page.evaluate(() =>
        Number(document.querySelector<HTMLElement>("#game")?.dataset.sunElevation ?? Number.NaN),
      );
    const lampGlow = () =>
      page.evaluate(() =>
        Number(document.querySelector<HTMLElement>("#game")?.dataset.lampGlow ?? 0),
      );
    await expect.poll(sun, { timeout: 30_000 }).toBeGreaterThan(0);
    const afternoonSun = await sun();

    await page.locator("#settings summary").click();
    await page.getByLabel("Weather").selectOption("rain");
    await expect(game).toHaveAttribute("data-weather", "rain", { timeout: 30_000 });
    await page.getByLabel("Time of day").selectOption("23");
    await expect.poll(sun, { timeout: 30_000 }).toBeLessThan(afternoonSun - 0.2);
    await expect.poll(lampGlow, { timeout: 30_000 }).toBeGreaterThan(0.9);
    await expect(page.locator("#time")).toHaveText(/^23:\d{2}$/);

    await page.getByLabel("Time of day").selectOption("15");
    await expect.poll(sun, { timeout: 30_000 }).toBeCloseTo(afternoonSun, 0);
    await page.getByLabel("Weather").selectOption("clear");
    await expect(game).toHaveAttribute("data-weather", "clear", { timeout: 30_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("plans a route to Belém on the map and travels there", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real");
    await page.locator("#street-map").click();
    await expect(page.locator(".lisboa-map-canvas")).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Belém", exact: true }).click();
    await expect(page.locator(".lisboa-map-place")).toContainText("T to travel");
    const route = await page.evaluate(() => {
      const raw = document.querySelector("#game")?.getAttribute("data-route");
      if (raw) return JSON.parse(raw) as { points?: number; distanceM?: number };
      const hook = (window as unknown as { __lisboaQA?: { map?: { route?: unknown } } }).__lisboaQA
        ?.map?.route;
      return (hook ?? null) as { points?: number; distanceM?: number } | null;
    });
    expect(route).not.toBeNull();
    expect(route!.points ?? 0).toBeGreaterThanOrEqual(2);
    expect(route!.distanceM ?? 0).toBeGreaterThan(1000);

    await page.keyboard.press("t");
    await expect
      .poll(() => game.getAttribute("data-travel"), { timeout: 120_000 })
      .toMatch(/^-?\d+,-?\d+$/);
    await expect(game).toHaveAttribute("data-waypoint", "");
    const travel = (await game.getAttribute("data-travel"))!.split(",").map(Number);
    expect(Math.hypot((travel[0] ?? 0) + 6790, (travel[1] ?? 0) - 1624)).toBeLessThan(500);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("leaves Jerónimos and fast-travels out to Rossio", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real");

    await page.evaluate(async () => {
      const qa = (window as unknown as { __lisboaQA: FlowsQA }).__lisboaQA;
      await qa.teleport(-6086.1, 1071.2);
    });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const qa = (window as unknown as { __lisboaQA?: FlowsQA }).__lisboaQA;
            return Boolean(qa?.interiors?.anchor("jeronimos"));
          }),
        { timeout: 90_000 },
      )
      .toBe(true);
    const anchor = await page.evaluate(() => {
      const qa = (window as unknown as { __lisboaQA?: FlowsQA }).__lisboaQA;
      return qa?.interiors?.anchor("jeronimos")?.entrance ?? null;
    });
    expect(anchor).not.toBeNull();
    await page.evaluate(
      async (entrance) => {
        const qa = (window as unknown as { __lisboaQA: FlowsQA }).__lisboaQA;
        const heading = qa.interiors?.anchor("jeronimos")?.entranceHeading ?? 0;
        await qa.teleport(entrance.x, entrance.z, heading);
      },
      { x: anchor!.x, z: anchor!.z },
    );
    await expect
      .poll(
        () =>
          page.evaluate(
            (entrance) => {
              const qa = (window as unknown as { __lisboaQA?: FlowsQA }).__lisboaQA;
              const p = qa?.player.state.position;
              if (!p) return "no-player";
              if (Math.hypot(p.x - entrance.x, p.z - entrance.z) > 6) return "far";
              return qa?.interiors?.prompt(p)?.action ?? "no-prompt";
            },
            { x: anchor!.x, z: anchor!.z },
          ),
        { timeout: 30_000 },
      )
      .not.toMatch(/^(no-player|far|no-prompt)$/);
    await page.keyboard.press("KeyF");
    await expect(game).toHaveAttribute("data-interior", "inside", { timeout: 30_000 });
    await expect(game).toHaveAttribute("data-interior-id", "jeronimos");

    await page.keyboard.press("m");
    await expect(page.locator(".lisboa-map-canvas")).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Rossio", exact: true }).click();
    await expect(page.locator(".lisboa-map-place")).toContainText("T to travel");
    await page.keyboard.press("t");
    await expect
      .poll(() => game.getAttribute("data-travel"), { timeout: 120_000 })
      .toMatch(/^-?\d+,-?\d+$/);
    await expect(game).toHaveAttribute("data-interior", "outside", { timeout: 30_000 });
    await expect(game).toHaveAttribute("data-interior-id", "");
    const arrived = await qaPosition(page);
    expect(arrived).not.toBeNull();
    expect(Math.hypot(arrived!.x + 281, arrived!.z + 697)).toBeLessThan(120);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("boards a stopped tram 28E, departs, drives the cab and alights", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(360_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=plaza");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real");

    let boarded = false;
    for (let attempt = 0; attempt < 5 && !boarded; attempt += 1) {
      await expect
        .poll(
          async () =>
            (await qaTransit(page))?.trams.some(
              (tram) => tram.speed < 0.3 && Boolean(tram.station),
            ),
          {
            timeout: 90_000,
          },
        )
        .toBe(true);
      const tram = await page.evaluate(() => {
        const transit = (window as unknown as { __lisboaQA?: FlowsQA }).__lisboaQA?.transit;
        return (
          transit?.trams.find((candidate) => candidate.speed < 0.3 && candidate.station) ?? null
        );
      });
      if (!tram) continue;
      await page.evaluate(async ({ x, z }) => {
        const qa = (window as unknown as { __lisboaQA: FlowsQA }).__lisboaQA;
        await qa.teleport(x, z, 0);
      }, tram);
      const offered = await expect
        .poll(async () => (await qaTransit(page))?.offer ?? "", { timeout: 25_000 })
        .toContain("Tram 28E")
        .then(() => true)
        .catch(() => false);
      if (!offered) continue;
      await page.keyboard.press("KeyF");
      boarded = await expect(game)
        .toHaveAttribute("data-mode", "transit", { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
    }
    expect(boarded, "No stopped tram 28E could be boarded").toBe(true);
    await expect
      .poll(async () => (await qaTransit(page))?.ride?.label ?? "", { timeout: 20_000 })
      .toContain("Tram 28E");
    const start = (await qaTransit(page))?.ride;
    expect(start).toBeTruthy();
    await expect
      .poll(
        async () => {
          const ride = (await qaTransit(page))?.ride;
          if (!ride) return 0;
          return Math.hypot(ride.x - start!.x, ride.z - start!.z);
        },
        { timeout: 120_000 },
      )
      .toBeGreaterThan(10);

    await page.keyboard.press("KeyG");
    await expect(page.locator("#controls")).toContainText("Driving the Tram 28E", {
      timeout: 20_000,
    });
    await page.keyboard.down("KeyS");
    try {
      await expect
        .poll(
          async () => {
            const transit = await qaTransit(page);
            const ride = transit?.ride;
            if (!ride) return false;
            return transit.trams.some(
              (tram) => Math.hypot(tram.x - ride.x, tram.z - ride.z) < 2 && tram.speed < 0.1,
            );
          },
          { timeout: 90_000 },
        )
        .toBe(true);
    } finally {
      await page.keyboard.up("KeyS");
    }
    await page.keyboard.press("KeyG");
    await expect(page.locator("#controls")).not.toContainText("Driving the Tram 28E", {
      timeout: 20_000,
    });
    await expect
      .poll(async () => (await qaTransit(page))?.ride?.canAlight ?? false, { timeout: 120_000 })
      .toBe(true);
    await page.keyboard.press("KeyF");
    await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 30_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("rides the Ascensor da Bica up the hill and alights at the top", async ({ page }) => {
    test.skip(!hasCity || !hasBica, "Requires local city tiles and the Bica alignment");
    test.setTimeout(480_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=bica");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real");
    await expect(page.locator("#controls")).toContainText("F board Bica", { timeout: 60_000 });
    await page.keyboard.press("KeyF");
    await expect(game).toHaveAttribute("data-mode", "transit", { timeout: 30_000 });
    await expect
      .poll(async () => Number(await game.getAttribute("data-bica-distance")), { timeout: 90_000 })
      .toBeGreaterThan(5);
    await expect
      .poll(async () => await game.getAttribute("data-bica-doors"), { timeout: 420_000 })
      .toBe("open");
    await expect
      .poll(async () => Number(await game.getAttribute("data-bica-distance")), { timeout: 30_000 })
      .toBeGreaterThan(200);
    await page.keyboard.press("KeyF");
    await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 30_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
