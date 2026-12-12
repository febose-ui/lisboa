import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { planCoastalDrive } from "./coastal-route.mjs";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/g12";
const quick = process.argv.includes("--quick");
const args =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
const browser = await chromium.launch({ args });
const evidence = { errors: [], drive: [] };
await mkdir(output, { recursive: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const game = page.locator("#game");
  const canvas = game.locator("canvas[aria-label='Lisbon in 3D']");
  const coach = page.locator(".game-onboarding");
  const shot = (name, element = canvas) =>
    element.screenshot({ path: join(output, `${name}.png`) });
  const notice = (name) => page.getByRole("button", { name, exact: true });
  const attribute = (name, value, timeout = 20_000) =>
    page.waitForFunction(
      ([name, value]) => document.querySelector("#game").dataset[name] === value,
      [name, value],
      { timeout },
    );
  const lesson = (value) => page.locator(`.game-onboarding[data-lesson='${value}']`).waitFor();
  const hold = async (keys, work) => {
    for (const key of keys) await page.keyboard.down(key);
    try {
      await work();
    } finally {
      for (const key of keys.reverse()) await page.keyboard.up(key);
    }
  };
  const delay = (ms) => page.waitForTimeout(ms);
  const stage = (x, z, heading = 0, drive = false) =>
    page.evaluate(
      ([x, z, heading, drive]) => window.__lisboaQA.teleport(x, z, heading, drive),
      [x, z, heading, drive],
    );
  const police = () => page.evaluate(() => window.__lisboaQA.police);
  page.on("pageerror", (error) => evidence.errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") evidence.errors.push(message.text());
  });

  await page.goto(`${origin}/?qa=1`);
  await attribute("screen", "title", 120_000);
  await notice("Credits").click();
  await attribute("screen", "credits");
  assert.ok(await page.getByRole("link", { name: "OpenStreetMap", exact: true }).isVisible());
  assert.ok(await page.getByRole("link", { name: /Copernicus/ }).isVisible());
  await shot("credits", page.locator(".game-menu-panel"));
  await notice("Back").click();
  await notice("New game").click();
  await lesson("walk");
  await shot("first-drive");
  // C8 starts the delivery immediately. Walk to the envelope, continue
  // north to the arcade, then turn west to the kerb where the car waits.
  const runUntil = async (key, predicate) => {
    try {
      await hold([key, "ShiftLeft"], () =>
        page.waitForFunction(predicate, null, { timeout: 30000 }),
      );
    } catch (error) {
      console.error("Missed approach", key, await page.evaluate(() => window.__lisboaQA.player));
      await shot("missed-approach");
      throw error;
    }
  };
  // Aim at the envelope using the normal mouse drag, keeping clear of
  // the eastern terrace. A sideways sprint can hit the fixed benches.
  await page.mouse.move(700, 470);
  await page.mouse.down();
  await page.mouse.move(780, 470, { steps: 8 });
  await page.mouse.up();
  await runUntil("KeyW", () => window.__lisboaQA.mission.objectiveIndex === 1);
  await lesson("enter");
  await shot("dispatch-pickup");
  await runUntil("KeyW", () => window.__lisboaQA.player.position.z <= -58.5);
  await runUntil("KeyA", () => window.__lisboaQA.player.position.x <= -39);
  await runUntil(
    "KeyW",
    () => window.__lisboaQA.player.position.z <= window.__lisboaQA.car.z + 2.4,
  );
  await page.keyboard.press("KeyE", { delay: 90 });
  await attribute("mode", "vehicle");
  assert.equal(await page.evaluate(() => window.__lisboaQA.car.id), "prototype-car");
  await lesson("drive");
  await hold(["KeyW"], () => lesson("brake"));
  await hold(["Space"], () => lesson("menus"));
  await coach.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => localStorage.getItem("lisboa:first-drive")), "1");
  await page.keyboard.press("KeyE", { delay: 80 });
  await attribute("mode", "on-foot");
  // Place the player on the print shop's approach, then walk through the live delivery trigger.
  await stage(-530, -314);
  await hold(["KeyW"], () =>
    page.waitForFunction(
      () => window.__lisboaQA.mission.completedMissionIds.includes("dispatch-at-dawn"),
      null,
      { timeout: 12_000 },
    ),
  );
  evidence.delivery = await page.evaluate(() => ({
    complete: window.__lisboaQA.mission.completedMissionIds,
    money: window.__lisboaQA.mission.moneyEur,
  }));
  assert.equal(evidence.delivery.money, 75);
  console.log("First drive and Dispatch at Dawn completed.");

  await stage(-24, -98);
  await page.waitForFunction(() => window.__lisboaQA.pedestrians.length > 10);
  for (let attempt = 0; attempt < 12 && !(await police()).level; attempt++) {
    await page.evaluate(async (index) => {
      const qa = window.__lisboaQA;
      const idle = qa.pedestrians.filter(({ activity }) => activity === "idle");
      const { position } = idle[index % idle.length] ?? qa.pedestrians[0];
      await qa.teleport(position.x, position.z + 1.18, 0);
    }, attempt);
    await page.keyboard.press("KeyQ", { delay: 120 });
    await delay(500);
  }
  evidence.wanted = (await police()).level;
  assert.ok(evidence.wanted > 0);
  await shot("wanted");
  const cleared = () => window.__lisboaQA.police.level === 0;
  await hold(["KeyS", "ShiftLeft"], () => delay(3800));
  try {
    await page.waitForFunction(cleared, null, { timeout: 24_000 });
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "TimeoutError") throw error;
    await stage(-820, 165);
    evidence.escapeApproachStaged = true;
    await page.waitForFunction(cleared, null, { timeout: 32_000 });
  }
  evidence.escaped = true;
  await shot("escaped");
  console.log("Witnessed offence and police escape verified.");

  const time = page.locator("#time-mode");
  const weather = page.locator("#weather-mode");
  await stage(-128, -296, -2.85, true);
  await time.selectOption("23");
  await weather.selectOption("rain");
  await page.waitForFunction(() => Number(document.querySelector("#game").dataset.wetness) > 0.39);
  await shot("wet-baixa");
  await page.evaluate(() => {
    const qa = window.__lisboaQA;
    const { x, z, y } = qa.car;
    return qa.view([x - 3, y + 2.4, z - 7], [x, y + 1, z + 24]);
  });
  await shot("rain-and-lamps");
  await page.evaluate(() => window.__lisboaQA.view(null));
  await weather.selectOption("clear");
  await time.selectOption("15");
  const oldRecovery = await page.evaluate(() => window.__lisboaQA.recoveries);
  await page.evaluate(() => window.__lisboaQA.sinkCar());
  await page.waitForFunction(
    (count) => window.__lisboaQA.recoveries > count && window.__lisboaQA.car.contacts >= 2,
    oldRecovery,
  );
  evidence.recovered = true;
  console.log("Rain, wet paving and fall-through recovery verified.");

  if (!quick) {
    // Match the C13 streaming benchmark. Only the long drive gets a
    // closed road. All earlier gameplay checks use live civilian traffic.
    await page.goto(origin + "/?world=lisbon&qa=1&traffic=0");
    await attribute("state", "ready", 120000);
    const route = await planCoastalDrive(page);
    await page.locator("#graphics-mode").selectOption("fast");
    const { x, z, heading } = route.entry;
    await stage(x, z, heading, true);
    const recoveries = await page.evaluate(() => window.__lisboaQA.recoveries);
    await page.evaluate(
      ({ points, offset }) => window.__lisboaQA.autopilot(points, 16, offset),
      route,
    );
    const started = Date.now();
    let lastProgress = started;
    let bestIndex = 0;
    for (;;) {
      const sample = await page.evaluate(() => {
        const qa = window.__lisboaQA;
        const car = qa.car;
        return {
          ...car,
          ground: qa.height(car.x, car.z),
          index: qa.autopilotIndex,
          recoveries: qa.recoveries,
        };
      });
      evidence.drive.push(sample);
      assert.equal(sample.recoveries, recoveries);
      assert.ok(
        sample.ground !== undefined && sample.y > sample.ground - 0.6 && sample.integrity > 0,
      );
      const finish = route.points.at(-1);
      if (
        sample.index >= route.points.length - 2 &&
        Math.hypot(sample.x - finish.x, sample.z - finish.z) < 24
      )
        break;
      if (sample.index > bestIndex) {
        bestIndex = sample.index;
        lastProgress = Date.now();
      }
      assert.ok(
        Date.now() - lastProgress < 22_000 && Date.now() - started < 780_000,
        "Coastal drive stopped progressing",
      );
      if (evidence.drive.length % 100 === 0)
        console.log(`Coastal drive: ${sample.index}/${route.points.length}`);
      await delay(350);
    }
    evidence.distance = route.distance;
    await page.evaluate(() => window.__lisboaQA.autopilot(null));
    await shot("arrived-belem");
    console.log(
      `Reached Belém after ${Math.round(route.distance)} m and ${evidence.drive.length} samples.`,
    );
  }

  await page.locator("#graphics-mode").selectOption("balanced");
  await time.selectOption("20.5");
  await stage(-5960, 1500, -1.6, true);
  await page.evaluate(() => window.__lisboaQA.view([-5900, 9, 1600], [-7000, 0, 1900]));
  await page.waitForFunction(() => Number(document.querySelector("#game").dataset.waterChunks) > 0);
  await delay(2500);
  await shot("tagus-sunset");
  assert.deepEqual(evidence.errors, []);
} finally {
  await browser.close();
  await writeFile(join(output, "polish.json"), JSON.stringify(evidence, null, 2));
}
