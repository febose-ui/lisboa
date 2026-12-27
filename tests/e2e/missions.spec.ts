import { expect, test, type Page } from "@playwright/test";
import type { Vec3 } from "../../src/contracts";
import type { GameplaySnapshot } from "../../src/gameplay/runtime";
import { hasCity } from "./support/city";
import { bootGame, watchErrors } from "./support/game";
import { during, holdFrames, installSteps, step, stepUntil } from "./support/steps";

interface MissionsQA {
  readonly mission: GameplaySnapshot;
  readonly car: { x: number; z: number; speed: number };
  readonly player: { position: Vec3 };
  readonly police: { level: number; units: readonly unknown[] };
  readonly places: readonly { id: string; heading: number; door: Vec3 }[];
  readonly interior?: { id: string };
  readonly health: number;
  readonly money: number;
  teleport(x: number, z: number, heading?: number, drive?: boolean): Promise<Vec3>;
  autopilot(path: readonly { x: number; z: number }[] | null, speed?: number): void;
  advanceTransit(
    line: string,
    stop: string,
    destination?: string,
  ): Promise<{ position: Vec3; heading: number }>;
  enterVehicle(id: string): boolean;
  addMoney(amount: number): number;
  injure(amount: number): number;
  deckSupport(x: number, z: number, feetY: number): { height: number } | undefined;
  crime(heat: number): number;
}
type QAWindow = { __lisboaQA: MissionsQA };

const mission = (page: Page) =>
  page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.mission);

/** Real Lisbon on a clock the spec moves, with the mission panel open. */
async function play(page: Page, query = "&traffic=0") {
  await installSteps(page);
  await bootGame(page, `/?world=lisbon&qa=1&gfx=low${query}`);
  await holdFrames(page);
  await page.locator("#mission-panel").evaluate((panel) => {
    (panel as HTMLDetailsElement).open = true;
  });
}
/** The panel's buttons, without the scrolling and stability waits a held clock never ends. */
const click = (page: Page, name: string) =>
  page.locator(`#mission-${name}`).evaluate((button) => (button as HTMLButtonElement).click());

async function start(page: Page, id: string) {
  await page.locator("#mission-list").evaluate((list, value) => {
    (list as HTMLSelectElement).value = value;
    list.dispatchEvent(new Event("change"));
  }, id);
  await click(page, "start");
  await step(page, 0.1);
  expect((await mission(page)).missionId).toBe(id);
}
const teleport = (page: Page, x: number, z: number, heading = 0, drive = false) =>
  during(
    page,
    page.evaluate(
      ([x, z, heading, drive]) =>
        (window as unknown as QAWindow).__lisboaQA.teleport(x, z, heading, drive),
      [x, z, heading, drive] as const,
    ),
  );

/** Marks every mission as done before, so any chapter can be started. */
async function unlock(page: Page) {
  await click(page, "save");
  await page.evaluate(() => {
    const save = JSON.parse(localStorage.getItem("lisboa-gameplay-v1")!);
    const options = document.querySelectorAll<HTMLOptionElement>("#mission-list option");
    save.completedMissionIds = [...options].map(({ value }) => value);
    localStorage.setItem("lisboa-gameplay-v1", JSON.stringify(save));
  });
  await click(page, "load");
  await step(page, 0.5);
}
/** Retries, and waits while the checkpoint's streets load. */
async function retry(page: Page) {
  await click(page, "retry");
  await stepUntil(page, "window.__lisboaQA.mission.mission.status === 'active'", 120);
}

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(600_000);

test("every mission starts with a marker, can be abandoned and offers its checkpoint", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await play(page);
  await unlock(page);
  const ids = await page
    .locator("#mission-list option")
    .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  expect(ids).toHaveLength(29);
  for (const id of ids) {
    await start(page, id);
    const { mission: state, objective } = await mission(page);
    expect(state.status, id).toBe("active");
    await expect(page.locator("#mission-current")).toBeVisible();
    await expect(page.locator("#mission-current")).toContainText(objective!.label.en);
    await expect(page.locator("#mission-current")).toContainText(" m");
    await click(page, "abandon");
    await step(page, 0.1);
    await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "failed");
    await expect(page.locator("#mission-retry")).toBeVisible();
    await retry(page);
    expect((await mission(page)).objective?.id, id).toBe(objective!.id);
    await click(page, "abandon");
    await step(page, 0.1);
  }
  expect(errors, errors.join("\n")).toEqual([]);
});

test("drives the Cais do Sodré fare, saves on the way, loads it back and is paid", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await play(page);
  await start(page, "taxi-cais-chiado");
  const current = page.locator("#mission-current");
  await expect(current).toContainText("needs the taxi from the Rossio rank");
  await teleport(page, -253, -694);
  await stepUntil(page, "window.__lisboaQA.ranks.some((r) => r.id === 'rank-taxi-rossio')", 60);
  await page.evaluate(() =>
    (window as unknown as QAWindow).__lisboaQA.enterVehicle("rank-taxi-rossio"),
  );
  await step(page, 0.5);
  await expect(current).not.toContainText("needs");
  await teleport(page, -23.5, -76.6, 0, true);
  const drive = async (x: number, z: number) => {
    const status = await page.evaluate(
      async ([x, z]) => {
        const graph = "/src/world/roads/graph.ts";
        const route = "/src/ui/route.ts";
        const [{ createRoadGraph }, { planRoute }, data] = await Promise.all([
          import(graph),
          import(route),
          fetch("/lisbon/road-graph.json").then((response) => response.json()),
        ]);
        const edges = data.edges.filter(
          (edge: { lanes: number; class: string; tunnel?: boolean }) =>
            edge.lanes > 0 && !edge.tunnel && !["pedestrian", "path"].includes(edge.class),
        );
        const { car, autopilot } = (window as unknown as QAWindow).__lisboaQA;
        const plan = planRoute(createRoadGraph({ ...data, edges }), car, { x, z });
        autopilot([{ x: car.x, z: car.z }, ...plan.points, { x, z }], 11);
        return plan.status;
      },
      [x, z] as const,
    );
    expect(status).toBe("ok");
  };
  await drive(-723, 83);
  await stepUntil(page, "window.__lisboaQA.mission.objectiveIndex === 1", 300);
  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.autopilot(null));
  await click(page, "save");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("lisboa-gameplay-v1")!));
  expect(saved.mission).toEqual({
    status: "active",
    missionId: "taxi-cais-chiado",
    objectiveIndex: 1,
  });
  await click(page, "abandon");
  await step(page, 0.1);
  expect((await mission(page)).mission.status).toBe("failed");
  await click(page, "load");
  await step(page, 0.5);
  const loaded = await mission(page);
  expect(loaded.objectiveIndex).toBe(1);
  expect(loaded.objectiveRemainingSeconds).toBeGreaterThan(0);
  expect(loaded.objectiveRemainingSeconds).toBeLessThanOrEqual(saved.objectiveRemainingSeconds);
  await expect(page.locator("#mission-status")).toContainText("Mission loaded");
  await drive(-522.04, -331.92);
  await stepUntil(page, "window.__lisboaQA.mission.mission.status === 'completed'", 240);
  const done = await mission(page);
  expect(done.moneyEur).toBe(14);
  expect(done.completedMissionIds).toContain("taxi-cais-chiado");
  await expect(page.locator("#mission-status")).toContainText("Mission complete");
  await expect(page.locator('.chapter-banner[data-kind="reward"]')).toContainText("+€14");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("the bridge chase opens with two stars and sends patrols", async ({ page }) => {
  const errors = watchErrors(page);
  await play(page, "");
  await start(page, "chase-ponte-25-abril");
  await stepUntil(page, "window.__lisboaQA.police.level >= 2", 5);
  await stepUntil(page, "window.__lisboaQA.police.units.length > 0", 60);
  await expect(page.locator(".pursuit-stars")).toContainText("★★");
  expect((await mission(page)).mission.status).toBe("active");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("arrest and injury end a mission, cost money once and leave it to be retried", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await play(page, "");
  const game = page.locator("#game");
  await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.addMoney(1000));
  for (const kind of ["hospital", "detained"] as const) {
    await start(page, "taxi-cais-chiado");
    const before = (await mission(page)).moneyEur;
    const from = kind === "hospital" ? { x: -11, z: 34 } : { x: -128, z: -296 };
    if (kind === "hospital")
      await page.evaluate(() => (window as unknown as QAWindow).__lisboaQA.injure(100));
    else {
      // Sit in the car on Rua do Ouro, still wanted, until a patrol makes the arrest.
      await teleport(page, -128, -296, -2.85, true);
      const released = await stepUntil(
        page,
        `(() => {
          const qa = window.__lisboaQA;
          const held = document.querySelector("#game").dataset.outcome === "detained";
          if (!held && qa.police.level < 2) qa.crime(0.3);
          return held;
        })()`,
        180,
      );
      expect(released).toBeGreaterThan(0);
    }
    await stepUntil(page, `document.querySelector("#game").dataset.outcome === "${kind}"`, 30);
    await expect(page.locator(".outcome-card")).toBeVisible();
    const healthAtRelease = (await mission(page)).health;
    // Released outside a station or a hospital, both far from where it happened.
    await stepUntil(
      page,
      `Math.hypot(window.__lisboaQA.player.position.x - ${from.x}, window.__lisboaQA.player.position.z - ${from.z}) > 100`,
      120,
    );
    await step(page, 0.1);
    expect((await mission(page)).mission.status).toBe("failed");
    await expect(page.locator(".drive-notice")).toContainText(
      "Mission failed · Retry from Missions in the menu",
    );
    const after = await mission(page);
    expect(after.moneyEur, kind).toBe(before - (kind === "hospital" ? 150 : 85));
    expect(after.health).toBe(kind === "hospital" ? 100 : healthAtRelease);
    expect(after.wanted.level).toBe(0);
    await expect(game).toHaveAttribute("data-mode", "on-foot");
    await retry(page);
    expect((await mission(page)).moneyEur).toBe(after.moneyEur);
    expect((await mission(page)).health).toBe(100);
    await click(page, "abandon");
    await step(page, 0.1);
  }
  expect(errors, errors.join("\n")).toEqual([]);
});

test("a mission keeps running behind a door, and loading or retrying comes back out", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await play(page);
  await unlock(page);
  await start(page, "a-new-coat");
  await teleport(page, 233, -753);
  await stepUntil(page, "window.__lisboaQA.places.some((p) => p.id === 'casa-ines')", 60);
  const door = await page.evaluate(() =>
    (window as unknown as QAWindow).__lisboaQA.places.find((p) => p.id === "casa-ines")!,
  );
  const goIn = async () => {
    await teleport(
      page,
      door.door.x - Math.sin(door.heading) * 1.6,
      door.door.z - Math.cos(door.heading) * 1.6,
      door.heading + Math.PI,
    );
    await page.keyboard.press("KeyF");
    await stepUntil(page, "window.__lisboaQA.interior && !window.__lisboaQA.fading", 5);
  };
  const outside = "!window.__lisboaQA.interior && !window.__lisboaQA.fading";
  await goIn();
  const before = (await mission(page)).objectiveRemainingSeconds!;
  await step(page, 3);
  expect((await mission(page)).objectiveRemainingSeconds).toBeCloseTo(before - 3, 1);
  await click(page, "save");
  await click(page, "load");
  await stepUntil(page, outside, 10);
  expect((await mission(page)).mission.status).toBe("active");

  await step(page, 1);
  await goIn();
  await stepUntil(page, "window.__lisboaQA.mission.mission.status === 'failed'", 200);
  await expect(page.locator(".drive-notice")).toContainText(
    "Out of time · Retry from Missions in the menu",
  );
  await retry(page);
  await stepUntil(page, outside, 10);
  await step(page, 0.1);
  await expect(page.locator(".drive-notice")).toContainText("Checkpoint restored");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("a save is not loaded on board a tram, and says why", async ({ page }) => {
  const errors = watchErrors(page);
  await play(page);
  await start(page, "taxi-cais-chiado");
  await click(page, "save");
  const board = page.evaluate(async () => {
    const qa = (window as unknown as QAWindow).__lisboaQA;
    const { position, heading } = await qa.advanceTransit("lavra", "anunciada");
    await qa.teleport(
      position.x - Math.cos(heading) * 2.5,
      position.z + Math.sin(heading) * 2.5,
      heading,
    );
    await qa.advanceTransit("lavra", "anunciada");
  });
  await during(page, board);
  await step(page, 0.1);
  await page.keyboard.press("KeyF");
  await step(page, 0.5);
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "transit");
  await click(page, "load");
  await step(page, 0.1);
  await expect(page.locator(".drive-notice")).toContainText("Get off before loading");
  await expect(page.locator("#game")).toHaveAttribute("data-mode", "transit");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("every target has a landing, deck or ferry within reach in the city", async ({ page }) => {
  const errors = watchErrors(page);
  await play(page);
  const missed: string[] = [];
  let checked = 0;
  const targets = await page.evaluate(async () => {
    // Imported by the page, because Vite resolves the JSON these modules read.
    const load = (path: string) => import(path);
    const {
      AZULEJO_TILES,
      LISBON_STORY,
      missionRule,
    }: typeof import("../../src/gameplay/lisbon-story") = await load(
      "/src/gameplay/lisbon-story.ts",
    );
    const { LISBON_JOBS }: typeof import("../../src/gameplay/lisbon-jobs") = await load(
      "/src/gameplay/lisbon-jobs.ts",
    );
    const { createMissionBriefs }: typeof import("../../src/gameplay/fixtures") = await load(
      "/src/gameplay/fixtures.ts",
    );
    return [
      ...[...LISBON_STORY, ...LISBON_JOBS, ...createMissionBriefs()].flatMap(({ mission }) =>
        mission.objectives.map((objective) => ({
          name: `${mission.id}/${objective.id}`,
          position: objective.position,
          radius: objective.radiusM,
          collectible: false,
          ...missionRule(mission.id, objective.id),
        })),
      ),
      ...AZULEJO_TILES.map(({ id, position }) => ({
        name: id,
        position,
        radius: 2.1,
        collectible: true,
        requirement: undefined,
        heightToleranceM: undefined,
      })),
    ];
  });
  const land = targets.filter(({ requirement }) => requirement !== "ferry");
  for (const { name, position, radius, requirement, heightToleranceM, collectible } of land) {
    const { x, y, z } = position;
    if (heightToleranceM !== undefined) {
      await during(
        page,
        page.evaluate(([x, z]) => (window as unknown as QAWindow).__lisboaQA.teleport(x, z), [
          x,
          z,
        ] as const),
      ).catch(() => undefined);
      const deck = await page.evaluate(
        ([x, z, y]) => (window as unknown as QAWindow).__lisboaQA.deckSupport(x, z, y),
        [x, z, y] as const,
      );
      if (!deck || Math.abs(deck.height - y) > heightToleranceM)
        missed.push(`${name}: deck ${deck?.height} for ${y}`);
      checked++;
      continue;
    }
    const drive = ["drive", "taxi", "tuktuk"].includes(requirement ?? "");
    const at = await teleport(page, x, z, 0, drive).catch((error: Error) => error.message);
    if (typeof at === "string") missed.push(`${name}: ${at.split("\n")[0]}`);
    else {
      const off = Math.hypot(at.x - x, at.z - z);
      if (off > radius) missed.push(`${name}: ${off.toFixed(1)} m of ${radius}`);
      else if (collectible) {
        await step(page, 0.25);
        await page.keyboard.press("KeyF");
        await step(page, 0.1);
        if (!(await mission(page)).collectibleIds.includes(name)) missed.push(`${name}: pickup`);
      }
    }
    if (drive) {
      await page.keyboard.press("KeyE");
      await step(page, 0.5);
    }
    checked++;
  }
  await teleport(page, -801, 326);
  await click(page, "save");
  await page.evaluate(() =>
    (window as unknown as QAWindow).__lisboaQA.advanceTransit(
      "ferry-cacilhas",
      "cais-do-sodre",
      "cacilhas",
    ),
  );
  await stepUntil(page, "window.__lisboaQA.transit.offer?.includes('Cacilhas')", 5);
  await page.keyboard.press("KeyF");
  await stepUntil(page, "window.__lisboaQA.transit.ride?.label.includes('Ferry')", 5);
  await click(page, "load");
  await step(page, 0.1);
  await expect(page.locator(".drive-notice")).toContainText("Get off before loading");
  for (const { position, radius } of targets.filter(({ requirement }) => requirement === "ferry")) {
    const ride = "window.__lisboaQA.transit.ride";
    await stepUntil(
      page,
      `Math.hypot(${ride}.x - ${position.x}, ${ride}.z - ${position.z}) <= ${radius}`,
      160,
    );
    checked++;
  }
  console.log("Checked", checked, missed);
  expect(checked).toBe(targets.length);
  expect(missed).toEqual([]);
  expect(errors, errors.join("\n")).toEqual([]);
});
