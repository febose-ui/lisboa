import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));
const CITY = "/?world=lisbon&spot=arch&gfx=fast";

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface InteriorAnchor {
  readonly id: string;
  readonly entrance: Point;
  readonly entranceHeading: number;
  readonly exit: Point;
  readonly exitHeading: number;
}

interface SoakQa {
  readonly renderer: { render: (...args: unknown[]) => unknown };
  readonly player: {
    readonly state: { readonly position: Point; readonly heading: number };
  };
  readonly car?: {
    readonly x: number;
    readonly z: number;
    readonly heading: number;
    readonly speed: number;
    readonly driving: boolean;
  };
  readonly weapons?: {
    readonly state: { readonly drawn: boolean; readonly active: string };
    readonly stats: { readonly shots: number; readonly hazards: number };
    fire(): boolean;
  };
  readonly missions?: {
    readonly snapshot: {
      readonly mission: { readonly status: string; readonly missionId?: string };
      readonly objective: { readonly id: string } | null;
      readonly objectiveIndex: number;
      readonly wanted: { readonly level: number; readonly evading: boolean };
      readonly completedMissionIds: readonly string[];
    };
    arrest(): number;
  };
  readonly interiors?: {
    readonly snapshot: {
      readonly state: string;
      readonly id: string | null;
      readonly busy: boolean;
      readonly active: boolean;
    };
    anchor(id: string): InteriorAnchor | undefined;
    prompt(position: Point): { readonly action: string; readonly id: string } | undefined;
    leave(): void;
  };
  teleport(
    x: number,
    z: number,
    heading?: number,
    drive?: boolean,
  ): Promise<{ x: number; z: number; heading: number; snapped: boolean }>;
  interact(): void;
}

interface CharacterBlock {
  readonly activeId: string;
  readonly characters: readonly {
    readonly id: string;
    readonly position: { readonly x: number; readonly y: number; readonly z: number };
    readonly heading: number;
    readonly vehicleId: string | null;
    readonly inVehicle: boolean;
  }[];
}

async function hideRenderer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA;
    qa.renderer.render = () => undefined;
  });
}

async function gameText(page: Page, attribute: string): Promise<string> {
  return (await page.locator("#game").getAttribute(attribute)) ?? "";
}

async function playerPose(page: Page): Promise<{ position: Point; heading: number; mode: string }> {
  return page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA;
    const position = qa.player.state.position;
    return {
      position: { x: position.x, y: position.y, z: position.z },
      heading: qa.player.state.heading,
      mode: document.querySelector<HTMLElement>("#game")?.dataset.mode ?? "",
    };
  });
}

async function carPose(
  page: Page,
): Promise<{ x: number; z: number; heading: number; speed: number }> {
  return page.evaluate(() => {
    const car = (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.car;
    return car
      ? { x: car.x, z: car.z, heading: car.heading, speed: car.speed }
      : { x: 0, z: 0, heading: 0, speed: 0 };
  });
}

async function characterBlock(page: Page): Promise<CharacterBlock> {
  return page.evaluate(() => {
    const raw = document.querySelector<HTMLElement>("#game")?.dataset.characterStates ?? "{}";
    return JSON.parse(raw) as CharacterBlock;
  });
}

async function openMissionPanel(page: Page): Promise<void> {
  const panel = page.locator("#mission-panel");
  if (!(await panel.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await page.locator("#mission-panel summary").click();
  }
}

async function closeMissionPanel(page: Page): Promise<void> {
  const panel = page.locator("#mission-panel");
  if (await panel.evaluate((element) => (element as HTMLDetailsElement).open)) {
    await page.locator("#mission-panel summary").click();
  }
}

async function clickSave(page: Page): Promise<void> {
  await openMissionPanel(page);
  await page.locator("#mission-save").click();
}

async function clickLoad(page: Page): Promise<void> {
  await openMissionPanel(page);
  await page.locator("#mission-load").click();
}

async function hold(page: Page, code: string, milliseconds: number): Promise<void> {
  await page.keyboard.down(code);
  await page.waitForTimeout(milliseconds);
  await page.keyboard.up(code);
}

/** Teleport beside the player's car and take it, retrying around traffic. */
async function enterCar(page: Page): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const car = await carPose(page);
    await page.evaluate(
      ({ x, z, heading }) =>
        (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.teleport(x, z, heading, false),
      car,
    );
    await page.keyboard.press("KeyE");
    const entered = await page
      .waitForFunction(
        () => document.querySelector<HTMLElement>("#game")?.dataset.mode === "vehicle",
        undefined,
        { timeout: 2500 },
      )
      .then(() => true)
      .catch(() => false);
    if (entered) return true;
    await page.evaluate(() => (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.interact());
    await page.waitForTimeout(250);
    if ((await gameText(page, "data-mode")) === "vehicle") return true;
  }
  return false;
}

/** Walk to a neat stop: a brief brake so the car is not still rolling. */
async function stopDriving(page: Page): Promise<void> {
  await hold(page, "Space", 450);
}

test.describe("gameplay soak", () => {
  test("combined actions, menus, characters, cars, saves, interiors and missions (Lisbon)", async ({
    page,
  }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 960, height: 540 });
    const errors = watchErrors(page);
    await bootGame(page, CITY);
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real", { timeout: 60_000 });
    await hideRenderer(page);
    const controls = page.locator("#controls");

    // Leash ball: play, kick, recall, stow.
    await page.keyboard.press("KeyG");
    await expect(controls).toContainText("Ready", { timeout: 10_000 });
    await page.keyboard.press("KeyK");
    await expect(controls).toHaveText(/In flight|Taut/);
    await page.keyboard.press("KeyR");
    await expect(controls).toContainText("Ready", { timeout: 10_000 });
    await page.keyboard.press("KeyG");
    await expect(controls).toContainText("G leash ball");

    // Weapons: draw, fire, wanted heat locks character switching.
    await page.keyboard.press("KeyQ");
    await expect(game).toHaveAttribute("data-weapon-state", "ready");
    expect(
      await page.evaluate(() =>
        (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.weapons!.fire(),
      ),
    ).toBe(true);
    await expect(game).toHaveAttribute("data-wanted", /^[1-5]$/, { timeout: 15_000 });
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "rui");
    await expect(game).toHaveAttribute("data-wheel", "closed");

    // Pause menu freezes the simulation, stows the gun, ignores Q and does not open the map.
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await expect(game).toHaveAttribute("data-weapon-state", "stowed", { timeout: 10_000 });
    const frozenFrame = Number(await game.getAttribute("data-frame"));
    await page.waitForTimeout(500);
    expect(Number(await game.getAttribute("data-frame"))).toBe(frozenFrame);
    await page.keyboard.press("KeyQ");
    await page.keyboard.press("KeyM");
    await page.waitForTimeout(250);
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    expect(await page.locator(".lisboa-map-canvas").count()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeHidden();
    const fine = await page.evaluate(() =>
      (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.missions!.arrest(),
    );
    expect(fine).toBeGreaterThanOrEqual(0);
    await expect(game).toHaveAttribute("data-wanted", "0", { timeout: 15_000 });

    // Mounting the map once must not poison later Escape, Tab or weapon input.
    // Closing the map restores keyboard focus to the #street-map HUD button, so
    // the first Tab steps past the end of the HUD keyboard ring and hands the
    // keyboard back to the game; the next Tab opens the character wheel.
    await page.locator("#street-map").click();
    await expect(page.locator(".lisboa-map-canvas")).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("Escape");
    await expect(page.locator(".lisboa-map-canvas")).toBeHidden({ timeout: 15_000 });
    await expect(page.locator("#street-map")).toBeFocused();
    await page.waitForTimeout(200);
    await page.keyboard.press("Tab");
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "amelia", { timeout: 10_000 });
    await page.keyboard.press("KeyQ");
    await expect(game).toHaveAttribute("data-weapon-state", "ready", { timeout: 10_000 });
    await page.keyboard.press("KeyQ");
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeHidden();

    // Drive as Amélia, switch away (car parked with no driver), Inês takes it over.
    expect(await enterCar(page)).toBe(true);
    await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
    await hold(page, "KeyW", 700);
    await stopDriving(page);
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "ines", { timeout: 10_000 });
    await expect(game).toHaveAttribute("data-mode", "on-foot");
    await expect
      .poll(
        async () => {
          const parked = await characterBlock(page);
          return parked.characters.find((entry) => entry.id === "amelia")?.inVehicle ?? false;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(await enterCar(page)).toBe(true);
    await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });

    // Save while driving, move away, load: the car returns to its saved pose.
    await hold(page, "KeyW", 600);
    await stopDriving(page);
    const savedCar = await carPose(page);
    await clickSave(page);
    await hold(page, "KeyW", 1200);
    await stopDriving(page);
    const movedCar = await carPose(page);
    expect(Math.hypot(movedCar.x - savedCar.x, movedCar.z - savedCar.z)).toBeGreaterThan(1);
    await clickLoad(page);
    await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 15_000 });
    await expect
      .poll(
        async () => {
          const now = await carPose(page);
          return Math.hypot(now.x - savedCar.x, now.z - savedCar.z);
        },
        { timeout: 15_000 },
      )
      .toBeLessThan(2.5);
    await closeMissionPanel(page);

    // Exit, walk on foot, save, change character, load, then reload the page and load again.
    await page.keyboard.press("KeyE");
    await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 10_000 });
    await hold(page, "KeyW", 400);
    await expect.poll(() => playerPose(page), { timeout: 10_000 }).toBeTruthy();
    const savedPose = await playerPose(page);
    expect(savedPose.mode).toBe("on-foot");
    await clickSave(page);
    await closeMissionPanel(page);
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "rui", { timeout: 10_000 });
    await hold(page, "KeyW", 300);
    await clickLoad(page);
    await expect(game).toHaveAttribute("data-character", "ines", { timeout: 10_000 });
    await expect(game).toHaveAttribute("data-mode", "on-foot", { timeout: 10_000 });
    await closeMissionPanel(page);
    await expect
      .poll(
        async () => {
          const now = await playerPose(page);
          return Math.hypot(
            now.position.x - savedPose.position.x,
            now.position.z - savedPose.position.z,
          );
        },
        { timeout: 15_000 },
      )
      .toBeLessThan(3);
    await page.reload();
    await bootGame(page, CITY);
    await dismissOnboarding(page);
    await expect(game).toHaveAttribute("data-world", "real", { timeout: 60_000 });
    await hideRenderer(page);
    await clickLoad(page);
    await expect(game).toHaveAttribute("data-character", "ines", { timeout: 15_000 });
    await closeMissionPanel(page);
    await expect
      .poll(
        async () => {
          const now = await playerPose(page);
          return Math.hypot(
            now.position.x - savedPose.position.x,
            now.position.z - savedPose.position.z,
          );
        },
        { timeout: 30_000 },
      )
      .toBeLessThan(4);

    // Interiors: weapons off, switching blocked, T does not eject, saving canonicalises the door.
    await page.evaluate(() =>
      (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.teleport(-6086.1, 1071.2),
    );
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            Boolean(
              (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.interiors!.anchor(
                "jeronimos",
              ),
            ),
          ),
        { timeout: 60_000 },
      )
      .toBe(true);
    const anchor = await page.evaluate(() =>
      (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.interiors!.anchor("jeronimos"),
    );
    expect(anchor).toBeTruthy();
    await page.evaluate(
      ({ x, z, heading }) =>
        (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.teleport(x, z, heading, false),
      { x: anchor!.entrance.x, z: anchor!.entrance.z, heading: anchor!.entranceHeading },
    );
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const qa = (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA;
            return qa.interiors?.prompt(qa.player.state.position)?.action ?? null;
          }),
        { timeout: 30_000 },
      )
      .not.toBeNull();
    await page.keyboard.press("KeyF");
    await expect(game).toHaveAttribute("data-interior", "inside", { timeout: 20_000 });
    await page.keyboard.press("KeyQ");
    await page.waitForTimeout(300);
    await expect(game).toHaveAttribute("data-weapon-state", "stowed");
    const interiorCharacter = await gameText(page, "data-character");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(400);
    await expect(game).toHaveAttribute("data-character", interiorCharacter);
    await expect(game).toHaveAttribute("data-wheel", "closed");
    await page.keyboard.press("KeyT");
    await page.waitForTimeout(500);
    await expect(game).toHaveAttribute("data-interior", "inside");
    expect(
      await page.evaluate(() =>
        Number(document.querySelector<HTMLElement>("#game")?.dataset.playerY ?? 0),
      ),
    ).toBeGreaterThan(100);
    await clickSave(page);
    const stored = await page.evaluate(() => localStorage.getItem("lisboa-gameplay-v1"));
    const block = JSON.parse(stored ?? "{}").characters as CharacterBlock;
    const active = block.characters.find((entry) => entry.id === block.activeId)!;
    expect(
      Math.hypot(active.position.x - anchor!.exit.x, active.position.z - anchor!.exit.z),
      "an interior save stores the landmark door",
    ).toBeLessThan(2);
    await closeMissionPanel(page);
    // Loading while inside leaves the interior and restores the saved street pose.
    await clickLoad(page);
    await expect(game).toHaveAttribute("data-interior", "outside", { timeout: 20_000 });
    await closeMissionPanel(page);
    await expect
      .poll(
        async () => {
          const now = await playerPose(page);
          return Math.hypot(now.position.x - anchor!.exit.x, now.position.z - anchor!.exit.z);
        },
        { timeout: 15_000 },
      )
      .toBeLessThan(5);

    // A rejected save must not move the active character.
    const beforeCorrupt = await playerPose(page);
    const goodSave = await page.evaluate(() => localStorage.getItem("lisboa-gameplay-v1"));
    await page.evaluate(() => {
      const raw = localStorage.getItem("lisboa-gameplay-v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) as { moneyEur?: number };
      parsed.moneyEur = -1;
      localStorage.setItem("lisboa-gameplay-v1", JSON.stringify(parsed));
    });
    await clickLoad(page);
    await expect(page.locator("#mission-status")).toContainText("No playable save", {
      timeout: 10_000,
    });
    await page.waitForTimeout(400);
    const afterCorrupt = await playerPose(page);
    expect(
      Math.hypot(
        afterCorrupt.position.x - beforeCorrupt.position.x,
        afterCorrupt.position.z - beforeCorrupt.position.z,
      ),
    ).toBeLessThan(1);
    await page.evaluate((raw) => {
      if (raw) localStorage.setItem("lisboa-gameplay-v1", raw);
    }, goodSave);
    await closeMissionPanel(page);

    // Missions: arrest ends an escape brief; all five briefs start and abandon cleanly.
    await openMissionPanel(page);
    await page.locator("#mission-list").selectOption("chase-ponte-25-abril");
    await page.locator("#mission-start").click();
    await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "active");
    await expect(game).toHaveAttribute("data-wanted", /^[1-5]$/, { timeout: 15_000 });
    await page.evaluate(() =>
      (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.missions!.arrest(),
    );
    await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "failed", {
      timeout: 15_000,
    });
    await expect(game).toHaveAttribute("data-wanted", "0", { timeout: 15_000 });
    for (const id of [
      "taxi-cais-chiado",
      "delivery-alfragide-baixa",
      "race-monsanto-loop",
      "chase-ponte-25-abril",
      "photo-tour-belem",
    ]) {
      await openMissionPanel(page);
      await page.locator("#mission-list").selectOption(id);
      await page.locator("#mission-start").click();
      await expect(page.locator("#mission-panel"), id).toHaveAttribute("data-mission-id", id);
      await expect(page.locator("#mission-panel"), id).toHaveAttribute(
        "data-mission-state",
        "active",
      );
      await openMissionPanel(page);
      await page.locator("#mission-abandon").click();
      await expect(page.locator("#mission-panel"), id).toHaveAttribute(
        "data-mission-state",
        "failed",
      );
    }
    await closeMissionPanel(page);

    const lastPose = await playerPose(page);
    expect(Number.isFinite(lastPose.position.x + lastPose.position.y + lastPose.position.z)).toBe(
      true,
    );
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("five minutes of mixed play keeps frames advancing, state finite and memory bounded", async ({
    page,
  }, testInfo) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(420_000);
    await page.setViewportSize({ width: 800, height: 450 });
    const errors = watchErrors(page);
    await bootGame(page, CITY);
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real", { timeout: 60_000 });
    await hideRenderer(page);

    // Mount the map once so the loop can toggle it cheaply with M.
    await page.locator("#street-map").click();
    await expect(page.locator(".lisboa-map-canvas")).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("Escape");
    await expect(page.locator(".lisboa-map-canvas")).toBeHidden({ timeout: 15_000 });
    await page.waitForTimeout(300);

    const memoryStart = await page.evaluate(
      () =>
        (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          ?.usedJSHeapSize ?? null,
    );
    const startFrame = Number(await game.getAttribute("data-frame"));
    const deadline = Date.now() + 300_000;
    const spots = [
      { x: 0, z: 0 },
      { x: -6809, z: 1728 },
      { x: -4647, z: -2492 },
      { x: 500, z: -500 },
    ];
    const times = ["8", "15", "20.5", "23"];
    const weathers = ["clear", "cloudy", "rain", "fog"];
    let step = 0;
    let previousFrame = startFrame;
    let minimumDelta = Number.POSITIVE_INFINITY;
    while (Date.now() < deadline) {
      const action = step % 9;
      if (action === 0) {
        await hold(page, "KeyW", 300);
        await hold(page, "ShiftLeft", 1);
        await page.keyboard.down("KeyW");
        await page.keyboard.down("ShiftLeft");
        await page.waitForTimeout(180);
        await page.keyboard.up("ShiftLeft");
        await page.keyboard.up("KeyW");
        await page.keyboard.press("Space");
        await page.waitForTimeout(120);
      } else if (action === 1) {
        await page.keyboard.press("KeyG");
        await page.waitForTimeout(120);
        await page.keyboard.press("KeyK");
        await page.waitForTimeout(160);
        await page.keyboard.press("KeyR");
        await page.waitForTimeout(160);
        await page.keyboard.press("KeyG");
      } else if (action === 2) {
        await page.keyboard.press("KeyQ");
        await page.waitForTimeout(120);
        await page.evaluate(() =>
          (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.weapons!.fire(),
        );
        await page.waitForTimeout(120);
        await page.keyboard.press("KeyQ");
        await page.evaluate(() =>
          (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.missions!.arrest(),
        );
        await page.waitForTimeout(200);
      } else if (action === 3) {
        await page.keyboard.press("Tab");
        await page.waitForTimeout(350);
        await page.keyboard.press("Tab");
        await page.waitForTimeout(350);
      } else if (action === 4) {
        await enterCar(page);
        await hold(page, "KeyW", 500);
        await stopDriving(page);
        if ((await gameText(page, "data-mode")) === "vehicle") {
          await page.keyboard.press("KeyE");
          await page
            .waitForFunction(
              () => document.querySelector<HTMLElement>("#game")?.dataset.mode === "on-foot",
              undefined,
              { timeout: 8000 },
            )
            .catch(() => undefined);
        }
      } else if (action === 5) {
        await page.keyboard.press("KeyM");
        await page.waitForTimeout(200);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(150);
      } else if (action === 6) {
        await page.evaluate(
          (settings) => {
            const timeSelect = document.querySelector<HTMLSelectElement>("#time-mode");
            const weatherSelect = document.querySelector<HTMLSelectElement>("#weather-mode");
            if (timeSelect) {
              timeSelect.value = settings.time;
              timeSelect.dispatchEvent(new Event("change", { bubbles: true }));
            }
            if (weatherSelect) {
              weatherSelect.value = settings.weather;
              weatherSelect.dispatchEvent(new Event("change", { bubbles: true }));
            }
          },
          { time: times[step % times.length]!, weather: weathers[step % weathers.length]! },
        );
        const spot = spots[step % spots.length]!;
        await page.evaluate(
          ({ x, z }) => (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA.teleport(x, z),
          spot,
        );
      } else if (action === 7) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(180);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(120);
      } else {
        await page.evaluate(() => {
          document.querySelector<HTMLButtonElement>("#mission-save")?.click();
          document.querySelector<HTMLButtonElement>("#mission-load")?.click();
        });
        await page.waitForTimeout(250);
      }
      await page.waitForTimeout(100);
      const state = await page.evaluate(() => {
        const node = document.querySelector<HTMLElement>("#game");
        const qa = (window as unknown as { __lisboaQA: SoakQa }).__lisboaQA;
        const p = qa.player.state.position;
        return {
          state: node?.dataset.state ?? null,
          mode: node?.dataset.mode ?? null,
          frame: Number(node?.dataset.frame ?? 0),
          finite: Number.isFinite(p.x + p.y + p.z + qa.player.state.heading),
          inBounds: Math.abs(p.x) < 20_000 && Math.abs(p.z) < 20_000 && Math.abs(p.y) < 500,
        };
      });
      expect(state.state, `iteration ${step}`).toBe("ready");
      expect(state.finite, `iteration ${step} position finite`).toBe(true);
      expect(state.inBounds, `iteration ${step} position within the city`).toBe(true);
      expect(["on-foot", "vehicle", "transit"]).toContain(state.mode);
      expect(state.frame, `iteration ${step} frame counter`).toBeGreaterThanOrEqual(previousFrame);
      minimumDelta = Math.min(minimumDelta, state.frame - previousFrame);
      previousFrame = state.frame;
      expect(errors, errors.join("\n")).toEqual([]);
      step += 1;
    }
    const endFrame = Number(await game.getAttribute("data-frame"));
    const memoryEnd = await page.evaluate(
      () =>
        (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          ?.usedJSHeapSize ?? null,
    );
    const summary = {
      iterations: step,
      seconds: 300,
      startFrame,
      endFrame,
      frames: endFrame - startFrame,
      minimumDelta,
      heapStartMB: memoryStart === null ? null : +(memoryStart / 1048576).toFixed(1),
      heapEndMB: memoryEnd === null ? null : +(memoryEnd / 1048576).toFixed(1),
      heapGrowthMB:
        memoryStart === null || memoryEnd === null
          ? null
          : +((memoryEnd - memoryStart) / 1048576).toFixed(1),
    };
    console.log(`gameplay soak: ${JSON.stringify(summary)}`);
    await testInfo.attach("soak.json", {
      body: JSON.stringify(summary, null, 2),
      contentType: "application/json",
    });
    expect(endFrame - startFrame).toBeGreaterThan(1000);
    expect(step).toBeGreaterThan(25);
    if (memoryStart !== null && memoryEnd !== null) {
      // A leak would grow without bound; 10 minutes of streaming stays far below this.
      expect(memoryEnd - memoryStart).toBeLessThan(200 * 1024 * 1024);
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
