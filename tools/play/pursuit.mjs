import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/g7";
const args =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const canvas = page.locator("#game canvas").first();
  const snapshot = () =>
    page.evaluate(() => ({
      police: window.__lisboaQA.police,
      car: window.__lisboaQA.car,
      mode: document.querySelector("#game").dataset.mode,
      position: document.querySelector("#game").dataset.position,
    }));
  const hold = async (keys, ms) => {
    for (const key of keys) await page.keyboard.down(key);
    try {
      await page.waitForTimeout(ms);
    } finally {
      for (const key of keys) await page.keyboard.up(key);
    }
  };

  await page.goto(`${origin}/?world=lisbon&spot=arch&gfx=fast`);
  await page.waitForFunction(() => window.__lisboaQA?.pedestrians.length > 10);

  // Stage an encounter by a stationary pedestrian. The Q input must land a punch.
  for (let attempt = 0; attempt < 12; attempt++) {
    await page.evaluate(async (index) => {
      const qa = window.__lisboaQA;
      const idle = qa.pedestrians.filter(({ activity }) => activity === "idle");
      const { position } = idle[index % idle.length] ?? qa.pedestrians[0];
      await qa.teleport(position.x, position.z + 1.18, 0);
    }, attempt);
    await page.keyboard.press("KeyQ", { delay: 120 });
    await page.waitForTimeout(500);
    if ((await snapshot()).police.level) break;
  }
  const assault = await snapshot();
  assert.equal(assault.police.level, 1);

  // Stage on the pavement beside a moving civilian car that a patrol can see.
  // Taking the simulated chassis with E must generate the second witnessed crime.
  for (let attempt = 0; attempt < 12; attempt++) {
    const staged = await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      const car = qa.trafficVehicles
        .filter(
          ({ type, speedMps, position }) =>
            speedMps < 6.5 && type !== "bus" && type !== "police" && qa.policeCanSee(position),
        )
        .sort((a, b) => a.speedMps - b.speedMps)[0];
      if (!car) return false;
      await qa.teleport(
        car.position.x + Math.cos(car.heading) * 2.2,
        car.position.z - Math.sin(car.heading) * 2.2,
        car.heading,
      );
      return true;
    });
    if (staged) {
      await page.keyboard.press("KeyE", { delay: 80 });
      await page.waitForTimeout(450);
      if ((await snapshot()).mode === "vehicle") break;
    }
    await page.waitForTimeout(550);
  }
  const theft = await snapshot();
  assert.equal(theft.mode, "vehicle");
  assert.equal(theft.police.level, 3);
  assert.notEqual(theft.car.id, "prototype-car");
  await page.waitForFunction(() => window.__lisboaQA.police.observed, null, { timeout: 20_000 });
  await page.locator(".pursuit-hud").waitFor();
  await canvas.screenshot({ path: join(output, "three-stars.png") });

  // Evade with driving and on-foot controls from here to the end of the run.
  await hold(["KeyW"], 4200);
  await hold(["Space"], 1400);
  const chase = await snapshot();
  assert.ok(Math.hypot(theft.car.x - chase.car.x, theft.car.z - chase.car.z) > 12);
  assert.ok(chase.police.units.some(({ mode }) => mode === "pursuit" || mode === "intercept"));
  await page.keyboard.down("KeyX");
  try {
    await page.waitForTimeout(600);
    await canvas.screenshot({ path: join(output, "chase.png") });
  } finally {
    await page.keyboard.up("KeyX");
  }
  await hold(["KeyW"], 7800);
  await page.keyboard.press("KeyE", { delay: 80 });
  await hold(["KeyW", "ShiftLeft"], 5200);
  const onFoot = await snapshot();
  assert.equal(onFoot.mode, "on-foot");
  const cleared = () => window.__lisboaQA.police.level === 0;
  let stagedOcclusion = false;
  try {
    await page.waitForFunction(cleared, null, { timeout: 32_000 });
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "TimeoutError") throw error;
    // Traffic can close the route during the chase. In that case stage the
    // last part of the test behind a building within sight range of a patrol.
    stagedOcclusion = await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      const search = qa.police.search;
      if (!search) return false;
      const officers = qa.trafficVehicles.filter(({ type }) => type === "police");
      const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      const options = qa.pedestrians.map(({ position }) => position);
      for (const radius of [30, 55, 75, search.radius - 6]) {
        for (let i = 0; i < 32; i++) {
          const angle = (i / 32) * 2 * Math.PI;
          const x = search.center.x + Math.cos(angle) * radius;
          const z = search.center.z + Math.sin(angle) * radius;
          const y = qa.height(x, z);
          if (y !== undefined && y > 0.5) options.push({ x, y, z });
        }
      }
      const shelters = options
        .filter(
          (position) =>
            distance(position, search.center) < search.radius &&
            officers.some(
              (unit) =>
                distance(position, unit.position) < 78 &&
                Math.abs(position.y - unit.position.y) < 5,
            ) &&
            !qa.policeCanSee(position),
        )
        .sort((a, b) => distance(b, search.center) - distance(a, search.center));
      for (const shelter of shelters.slice(0, 10)) {
        const landing = await qa.teleport(shelter.x, shelter.z);
        const y = qa.height(landing.x, landing.z) ?? shelter.y;
        if (distance(landing, search.center) < search.radius && !qa.policeCanSee({ ...landing, y }))
          return true;
      }
      return false;
    });
    assert.ok(stagedOcclusion, "No walkable cover position in the search area");
    await page.waitForFunction(cleared, null, { timeout: 36_000 });
  }
  await page.locator(".pursuit-hud").waitFor({ state: "hidden" });
  const escaped = await snapshot();
  await canvas.screenshot({ path: join(output, "escaped.png") });
  await writeFile(
    join(output, "pursuit.json"),
    JSON.stringify({ assault, theft, chase, onFoot, stagedOcclusion, escaped, errors }, null, 2) +
      "\n",
  );
  assert.deepEqual(errors, []);
  console.log(`Three stars, active pursuit and escape verified. Canvas captures in ${output}.`);
} finally {
  await browser.close();
}
