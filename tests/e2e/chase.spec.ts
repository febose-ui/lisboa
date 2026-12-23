import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

interface TrafficCar {
  readonly id: string;
  readonly type: string;
  readonly x: number;
  readonly z: number;
  readonly distance: number;
  readonly speed: number;
}

interface TrafficVehicle {
  readonly id: string;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly heading: number;
  readonly speedMps: number;
}

interface PoliceUnit {
  readonly id: string;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly heading: number;
  readonly speedMps: number;
}

interface QA {
  trafficNear(radius?: number): TrafficCar[];
  teleport(
    x: number,
    z: number,
    heading?: number,
    drive?: boolean,
  ): Promise<{ x: number; z: number; heading: number; snapped: boolean }>;
  interact(): void;
  readonly car?: { readonly driving?: boolean; readonly type?: string };
  traffic?: {
    readonly state?: {
      readonly vehicles: readonly TrafficVehicle[];
    };
    readonly pursuit?: {
      readonly units: readonly PoliceUnit[];
    };
  };
  police?: {
    readonly state: {
      readonly officers: readonly { readonly id: string; readonly position: unknown }[];
    };
  };
}

const qaScript = () => {
  const holder = window as unknown as {
    __oscillators?: OscillatorNode[];
    __lisboaQA?: QA;
  };
  holder.__oscillators = [];
  const create = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function (this: AudioContext) {
    const oscillator = create.call(this);
    holder.__oscillators!.push(oscillator);
    return oscillator;
  };
};

/** Keeps the T shortcut firing while a slow software frame renders the flash. */
async function expectTravelHint(page: Page, text: string): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as { __tPress?: number };
    holder.__tPress = window.setInterval(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", bubbles: true }));
    }, 120);
  });
  try {
    await expect(page.locator("#controls")).toContainText(text, { timeout: 20_000 });
  } finally {
    await page.evaluate(() => {
      const holder = window as unknown as { __tPress?: number };
      if (holder.__tPress !== undefined) window.clearInterval(holder.__tPress);
      holder.__tPress = undefined;
    });
  }
}

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

test("takes an occupied car, starts a chase on foot and is arrested with the siren on", async ({
  page,
}) => {
  test.skip(!hasCity, "Requires local city tiles");
  test.setTimeout(420_000);
  const errors = watchErrors(page);
  await page.addInitScript(qaScript);
  await page.setViewportSize({ width: 800, height: 450 });
  // Rua Augusta is the default Lisbon start with dense through-traffic for the
  // car theft; Praça do Comércio now spawns service vehicles but remains a
  // pedestrian square with fewer drivable edges for the chase.
  await bootGame(page, "/?world=lisbon");
  await dismissOnboarding(page);
  const game = page.locator("#game");

  await page.getByRole("button", { name: "Enable sound" }).click();
  await expect(page.locator("#sound-toggle")).toHaveText("Mute sound");
  await expect(game).toHaveAttribute("data-traffic", /^[1-9]/, { timeout: 60_000 });
  let stolen = false;
  for (let attempt = 0; attempt < 45 && !stolen; attempt += 1) {
    const forceStop = attempt === 0 || attempt % 6 === 0;
    const result = await page.evaluate(async (stopAhead) => {
      const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
      const near = qa.trafficNear(140);
      const slow = near.find((car) => Math.abs(car.speed) < 3.2);
      if (slow) {
        const vehicle = qa.traffic?.state?.vehicles.find((car) => car.id === slow.id);
        if (vehicle) {
          await qa.teleport(vehicle.position.x, vehicle.position.z, vehicle.heading, false);
          qa.interact();
          return { taken: Boolean(qa.car?.driving) };
        }
      }
      if (stopAhead && near.length) {
        const vehicle = qa.traffic?.state?.vehicles.find((car) => car.id === near[0]!.id);
        if (vehicle) {
          const x = vehicle.position.x - Math.sin(vehicle.heading) * 9;
          const z = vehicle.position.z - Math.cos(vehicle.heading) * 9;
          await qa.teleport(x, z, vehicle.heading, false);
        }
      }
      return { taken: false };
    }, forceStop);
    if (result.taken) {
      stolen = true;
      break;
    }
    await page.waitForTimeout(forceStop ? 3000 : 1000);
  }
  expect(stolen, "could not take an occupied traffic car").toBe(true);
  await expect(game).toHaveAttribute("data-mode", "vehicle");
  await expect(game).toHaveAttribute("data-car", /^(?!prototype-car)/);
  await expect(game).toHaveAttribute("data-wanted", /^[1-5]$/, { timeout: 20_000 });

  await expectTravelHint(page, "Lose the police before travelling");

  await expect(game).toHaveAttribute("data-police", /^[1-9]/, { timeout: 180_000 });
  const placed = await page.evaluate(async () => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    const unit = qa.traffic?.pursuit?.units[0];
    if (!unit) return false;
    if (qa.car?.driving) qa.interact();
    const x = unit.position.x - Math.sin(unit.heading) * 30;
    const z = unit.position.z - Math.cos(unit.heading) * 30;
    await qa.teleport(x, z, unit.heading, false);
    return true;
  });
  expect(placed).toBe(true);
  await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 20_000 });
  await expect(game).toHaveAttribute("data-officers", /^[1-9]/, { timeout: 180_000 });
  await expect
    .poll(async () => Number(await game.getAttribute("data-siren")), { timeout: 120_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const holder = window as unknown as { __oscillators?: OscillatorNode[] };
          const frequencies = (holder.__oscillators ?? []).map(
            (oscillator) => oscillator.frequency.value,
          );
          return (
            frequencies.some((value) => Math.abs(value - 510) < 0.01) &&
            frequencies.some((value) => Math.abs(value - 0.9) < 0.01)
          );
        }),
      { timeout: 60_000 },
    )
    .toBe(true);

  const officers = await page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: QA }).__lisboaQA;
    return qa.police?.state.officers.length ?? 0;
  });
  expect(officers).toBeGreaterThan(0);
  await test.info().attach("chase-officers.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await expect(game).toHaveAttribute("data-wanted", "0", { timeout: 240_000 });
  await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 30_000 });
  await expect(game).toHaveAttribute("data-officers", "0", { timeout: 30_000 });
  await test.info().attach("chase-arrested.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await expectTravelHint(page, "Set a waypoint on the map first");
  expect(errors, errors.join("\n")).toEqual([]);
});
