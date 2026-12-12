/** Fresh player flow. No actor, camera, mission, inventory or time writes via QA.
 * The only actions are mouse drags, keys and a click on the real road map. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/starter";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const report = { steps: [], errors: [] };
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
// Ignore Vite hot reload during a playthrough on a shared dev server.
await page.routeWebSocket("**/*", () => {});
page.on("pageerror", (e) => report.errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") report.errors.push(m.text());
});
page.on("requestfailed", (r) => {
  if (r.failure()?.errorText !== "net::ERR_ABORTED") report.errors.push(r.url());
});

const press = (key) => page.keyboard.press(key, { delay: 85 });
const wait = (predicate, timeout = 30000) => page.waitForFunction(predicate, null, { timeout });
const lesson = (id) => page.locator(`.game-onboarding[data-lesson="${id}"]`).waitFor();
async function capture(name) {
  const snapshot = await page.evaluate(() => {
    const { car, player, mission, recoveries } = window.__lisboaQA;
    return {
      position: player.position,
      car,
      goal: mission.objective?.id,
      completed: mission.completedMissionIds,
      reward: mission.moneyEur,
      recoveries,
    };
  });
  report.steps.push({ name, ...snapshot });
  console.log(name, snapshot.goal ?? snapshot.completed, snapshot.car.x, snapshot.car.z);
  await page.screenshot({ path: join(output, name + ".jpg"), quality: 84 });
  return snapshot;
}
async function hold(keys, until) {
  for (const key of keys) await page.keyboard.down(key);
  try {
    await until();
  } finally {
    for (const key of keys.reverse()) await page.keyboard.up(key);
  }
}

async function travelToChiado() {
  await press("KeyM");
  const map = page.locator(".lisboa-live-map[data-map='open'] .lisboa-map-canvas");
  await map.waitFor({ timeout: 60000 });
  // Use the same projected mission pin as the player. The Almada extension
  // changes the full-map bounds, and the marker must track zoom and pan.
  const shop = page.getByRole("button", { name: "Chiado print shop", exact: true });
  await shop.waitFor();
  await capture("printshop-pin");
  await shop.click();
  await shop.waitFor({ state: "hidden" });
  await page.getByText("Chiado print shop · T Travel", { exact: true }).waitFor();
  await wait(() => !!document.querySelector("#game").dataset.waypoint);
  report.waypoint = await page.locator("#game").getAttribute("data-waypoint");
  const [x, z] = report.waypoint.split(",").map(Number);
  assert(Math.hypot(x + 530, z + 345) <= 25, report.waypoint);
  console.log("Largo do Chiado", report.waypoint);
  await capture("map");
  await press("KeyT");
  await wait(
    () => window.__lisboaQA.mission.completedMissionIds.includes("dispatch-at-dawn"),
    12000,
  );
}

try {
  await page.goto(origin + "/");
  await wait(() => document.querySelector("#game")?.dataset.screen === "title", 120000);
  await capture("title");
  await press("Enter");
  await lesson("walk");
  const start = await capture("walk");
  assert.equal(start.goal, "envelope");
  assert.ok(
    Math.hypot(start.car.x + 40.9, start.car.z + 61.9) < 1.5,
    "Starter must be on the north kerb",
  );
  await page.mouse.move(700, 470);
  await page.mouse.down();
  await page.mouse.move(780, 470, { steps: 8 });
  await page.mouse.up();
  const run = (key, predicate) => hold([key, "ShiftLeft"], () => wait(predicate));
  await run("KeyW", () => window.__lisboaQA.mission.objectiveIndex === 1);
  await lesson("enter");
  await page.locator(".onboarding-car").waitFor();
  await page
    .locator("#mission-current")
    .filter({ hasText: "Reach the turquoise hatchback" })
    .waitFor();
  await capture("envelope");
  await run("KeyW", () => window.__lisboaQA.player.position.z <= -58.5);
  await run("KeyA", () => window.__lisboaQA.player.position.x <= -39);
  await run("KeyW", () => window.__lisboaQA.player.position.z <= window.__lisboaQA.car.z + 2.4);
  await press("KeyE");
  await lesson("drive");
  await page.waitForTimeout(1000);
  const entry = await capture("starter");
  assert.equal(entry.car.id, "prototype-car");
  assert.equal(entry.goal, "printshop");
  await page
    .locator("#mission-current")
    .filter({ hasText: "Deliver the envelope in Chiado" })
    .waitFor();
  await hold(["KeyW"], () => lesson("brake"));
  const driving = await capture("driving");
  assert.ok(driving.car.speed > 2);
  assert.ok(Math.hypot(driving.car.x - entry.car.x, driving.car.z - entry.car.z) > 5);
  await hold(["Space"], () => lesson("menus"));
  await capture("menus");
  await page.locator(".game-onboarding").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => localStorage.getItem("lisboa:first-drive")), "1");
  await travelToChiado();
  await page.waitForTimeout(1000);
  const finish = await capture("delivery");
  assert.equal(finish.reward, 75);
  assert.equal(await page.locator(".lisboa-live-map .lisboa-gps").isVisible(), false);
  assert.equal(finish.recoveries, 0);
  assert.deepEqual(report.errors, []);
  console.log(
    "PASS New game → tutorial → kerb hatchback → real map travel → Dispatch at Dawn, €75",
  );
} catch (error) {
  await capture("failed").catch(() => {});
  console.error(report.steps.at(-1), report.errors);
  throw error;
} finally {
  await browser.close();
  await writeFile(join(output, "starter.json"), JSON.stringify(report, null, 2) + "\n");
}
