import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/placement";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const report = { errors: [] };
// Ignore Vite hot reload during a playthrough on a shared dev server.
await page.routeWebSocket("**/*", () => {});
page.on("pageerror", (error) => report.errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") report.errors.push(message.text());
});
const shot = (name) => page.screenshot({ path: join(output, name + ".jpg"), quality: 84 });
const boot = async (query) => {
  await page.goto(origin + "/?world=lisbon" + query);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    { timeout: 120000 },
  );
  return page.evaluate(() => ({
    hour: window.__lisboaQA.hour,
    selector: document.querySelector("#time-mode").value,
  }));
};
const car = () => page.evaluate(() => window.__lisboaQA.car);
async function pullAway(name) {
  const start = await car();
  assert.ok(start.contacts >= 3, "Expected wheels on ground");
  await shot(name);
  await page.keyboard.down("KeyW");
  try {
    await page.waitForFunction(
      (car) => Math.hypot(window.__lisboaQA.car.x - car.x, window.__lisboaQA.car.z - car.z) >= 5,
      start,
      { timeout: 5000 },
    );
  } finally {
    await page.keyboard.up("KeyW");
  }
  const moved = await car();
  await shot(name + "-moving");
  return { start, moved };
}
try {
  report.ordinary = await boot("&hour=23");
  assert.ok(Math.abs(report.ordinary.hour - 23) < 0.2);
  assert.equal(report.ordinary.selector, "23");
  await shot("night");
  report.qa = await boot("&qa=1&hour=20.5");
  assert.ok(Math.abs(report.qa.hour - 20.5) < 0.2);
  assert.equal(report.qa.selector, "20.5");
  await shot("sunset");
  await page.evaluate(() => window.__lisboaQA.setHour(8));
  await page.waitForFunction(() => document.querySelector("#time-mode").value === "8");
  await page.locator("#time-mode").selectOption("15");
  await page.waitForFunction(() => Math.abs(window.__lisboaQA.hour - 15) < 0.2);
  report.requested = { x: 533, z: -524, heading: 2.15 };
  report.landed = await page.evaluate(
    ({ x, z, heading }) => window.__lisboaQA.teleport(x, z, heading, true),
    report.requested,
  );
  console.log("Landing", report.landed);
  assert.ok(report.landed.snapped);
  assert.ok(
    Math.hypot(report.requested.x - report.landed.x, report.requested.z - report.landed.z) < 35,
  );
  await page.waitForTimeout(1500);
  report.arrival = await pullAway("portas");
  assert.equal(await page.evaluate(() => window.__lisboaQA.recoveries), 0);
  await page.evaluate(() => window.__lisboaQA.sinkCar());
  await page.waitForFunction(() => window.__lisboaQA.recoveries === 1);
  await page.waitForTimeout(1500);
  report.recovery = await pullAway("recovered");
  report.reasons = await page.evaluate(() =>
    window.__lisboaQA.recoveryLog.map((event) => event.reason),
  );
  assert.deepEqual(report.reasons, ["fell"]);
  assert.deepEqual(report.errors, []);
  console.log("PASS Portas do Sol arrival, intentional recovery and hour overrides");
} catch (error) {
  await shot("failed").catch(() => {});
  console.error(report, await car().catch(() => {}));
  throw error;
} finally {
  await browser.close();
  await writeFile(join(output, "placement.json"), JSON.stringify(report, null, 2) + "\n");
}
