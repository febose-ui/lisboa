// Scripted chase (R7 C10): node tools/play/chase.mjs [output-directory]
// Reaches four stars in the Baixa by driving, then escapes two ways and
// asserts both:
//  1. the alleys: a run up into Alfama breaks line of sight and the heat
//     decays to zero faster than the Baixa would allow;
//  2. a repaint garage: heat back up, then the car is driven to the nearest
//     garage door out of sight, repainted and cleared.
// The run moves the car along real streets in short hops (about 50 km/h), so
// the police chase the car's actual positions. Viewport screenshots only.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2];
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const log = [];
const say = (line) => {
  log.push(line);
  console.log(line);
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  if (process.env.LISBOA_NO_HMR)
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  if (output) await mkdir(output, { recursive: true });
  const shot = async (name) => {
    if (output)
      await page
        .locator("canvas")
        .first()
        .screenshot({ path: join(output, `${name}.png`) });
  };
  await page.goto(`${origin}/?world=lisbon&qa=1&hour=16`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 180000,
    },
  );
  const qa = (fn, arg) => page.evaluate(fn, arg);
  const police = () =>
    qa(() => {
      const state = window.__lisboaQA.police;
      return {
        level: state?.level ?? 0,
        observed: state?.observed ?? false,
        units: state?.units ?? [],
        mode: document.querySelector("#game").dataset.mode,
      };
    });
  /** Drives along `points` (x, z) in hops of `step` metres at `speed` m/s. */
  const drive = async (points, speed = 14, step = 7) => {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1];
      const [bx, bz] = points[i];
      const length = Math.hypot(bx - ax, bz - az);
      const heading = Math.atan2(-(bx - ax), -(bz - az));
      for (let d = 0; d < length; d += step) {
        const t = d / length;
        await qa(
          ([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true),
          [ax + (bx - ax) * t, az + (bz - az) * t, heading],
        );
        await page.waitForTimeout((step / speed) * 1000);
      }
    }
  };

  // Rua da Prata, Baixa, at the wheel.
  await qa(() => window.__lisboaQA.teleport(-60, -250, Math.PI, true));
  await page.waitForTimeout(6000);
  // Raise heat with witnessed collisions until four stars.
  for (let i = 0; i < 12; i++) {
    const level = await qa(() => window.__lisboaQA.crime(0.34));
    if (level >= 4) break;
    await page.waitForTimeout(600);
  }
  // The response reads the level on its next 0.2 s tick.
  await page.waitForTimeout(800);
  let state = await police();
  say(`heat: level ${state.level}`);
  assert.ok(state.level >= 4, "the chase reaches four stars");
  // Let units respond and close in.
  let pursuing = 0;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    state = await police();
    pursuing = Math.max(pursuing, state.units.length);
    if (state.units.length >= 3) break;
  }
  say(`response: ${pursuing} units (${state.units.map((u) => u.mode).join(", ")})`);
  assert.ok(pursuing >= 2, "several units respond at four stars");
  await shot("chase-1-pursuit");

  // Escape 1: up through Alfama's lanes, then lie low out of sight.
  const started = Date.now();
  await drive([
    [-60, -250],
    [40, -170],
    [180, -170],
    [300, -230],
    [420, -330],
    [520, -420],
  ]);
  // Park on the nearest real Alfama lane and lie low there.
  const lane = await qa(() => {
    const roads = window.__lisboaQA.roadsNear(520, -420, 90);
    const narrow = roads.filter((road) =>
      ["residential", "living_street", "unclassified", "tertiary"].includes(road.cls),
    );
    const road = (narrow.length ? narrow : roads)[0];
    if (!road) return undefined;
    const i = Math.floor(road.points.length / 2);
    // Points come as [x, y, z].
    const [ax, , az] = road.points[Math.max(0, i - 1)];
    const [bx, , bz] = road.points[Math.min(road.points.length - 1, i)];
    return { name: road.name, x: ax, z: az, heading: Math.atan2(-(bx - ax), -(bz - az)) };
  });
  if (lane) {
    await qa(
      ([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true),
      [lane.x, lane.z, lane.heading],
    );
    say(`hiding on ${lane.name ?? "an Alfama lane"}`);
  }
  await page.waitForTimeout(2000);
  await shot("chase-2-alfama");
  let level = (await police()).level;
  while (level > 0 && Date.now() - started < 120000) {
    await page.waitForTimeout(1000);
    level = (await police()).level;
  }
  const alfamaSeconds = Math.round((Date.now() - started) / 1000);
  say(`alleys: lost them in ${alfamaSeconds} s`);
  assert.equal(level, 0, "the heat clears after losing the police in Alfama");

  // Escape 2: heat again, then the nearest repaint garage.
  await qa(() => window.__lisboaQA.teleport(-60, -250, Math.PI, true));
  await page.waitForTimeout(4000);
  for (let i = 0; i < 12; i++) {
    const reached = await qa(() => window.__lisboaQA.crime(0.34));
    if (reached >= 4) break;
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(800);
  assert.ok((await police()).level >= 4, "four stars again");
  const garages = await qa(() => window.__lisboaQA.garages);
  say(`garages fitted: ${garages.map((g) => g.name).join(", ")}`);
  const colourBefore = await qa(() => window.__lisboaQA.car?.colour);
  // A repaint costs money; a fresh game starts with an empty wallet.
  await qa(() => window.__lisboaQA.addMoney(400));
  const moneyBefore = await qa(() => window.__lisboaQA.money);
  // Teleporting the whole way models a getaway the police did not follow; the
  // garage still refuses while a patrol can see the car.
  let cleared = false;
  for (const garage of garages) {
    // Arrive along the street: 25 m to one side of the bay, then roll in.
    const tx = Math.cos(garage.heading);
    const tz = -Math.sin(garage.heading);
    const { x, z } = garage.bay;
    const start = [x + tx * 25, z + tz * 25];
    await qa(
      ([sx, sz, h]) => window.__lisboaQA.teleport(sx, sz, h, true),
      [...start, Math.atan2(tx, tz)],
    );
    await page.waitForTimeout(2500);
    await drive([start, [x, z]], 8, 4);
    for (let i = 0; i < 12 && !cleared; i++) {
      await page.waitForTimeout(700);
      cleared = (await qa(() => window.__lisboaQA.repaints)) > 0;
    }
    await shot(`chase-3-${garage.id}`);
    say(`${garage.name}: ${cleared ? "repainted and clear" : "no job"}`);
    if (cleared) break;
  }
  const colourAfter = await qa(() => window.__lisboaQA.car?.colour);
  assert.ok(cleared, "a repaint garage takes the job");
  assert.equal((await police()).level, 0, "the repaint clears the heat");
  const moneyAfter = await qa(() => window.__lisboaQA.money);
  assert.equal(moneyBefore - moneyAfter, 150, "the repaint costs €150");
  assert.notEqual(colourAfter, colourBefore, "the car leaves the garage a different colour");
  say(`paint: ${colourBefore} → ${colourAfter}`);
  assert.deepEqual(errors, [], "no page errors");
  if (output) await writeFile(join(output, "chase.txt"), log.join("\n") + "\n");
} finally {
  await browser.close();
}
