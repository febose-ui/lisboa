// Recorded GPS drive: node tools/play/route-drive.mjs <outDir> <fromX,fromZ> <toX,toZ> [speed] [summary.json]
// Plans the in-game route, drives it on the QA autopilot, samples the car every
// two seconds (position, ground clearance, wheel contacts, recoveries, damage)
// and records a video plus a screenshot each minute. Fails on fall-through.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [out, fromArg, toArg, speedArg, summaryPath] = process.argv.slice(2);
const [fromX, fromZ] = fromArg.split(",").map(Number);
const [toX, toZ] = toArg.split(",").map(Number);
const speed = Number(speedArg ?? 15);
mkdirSync(out, { recursive: true });
const origin = process.env.LISBOA_ORIGIN ?? "http://127.0.0.1:5181";
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: out, size: { width: 960, height: 540 } },
});
const page = await context.newPage();
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(`${origin}/?world=lisbon${process.env.LISBOA_QUERY ?? ""}`);
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 180000,
});
const qa = (fn, arg) => page.evaluate(fn, arg);
await qa(([x, z]) => window.__lisboaQA.teleport(x, z, 0, true), [fromX, fromZ]);
await page.waitForTimeout(2500);
const route = await qa(([x, z]) => window.__lisboaQA.routeTo(x, z), [toX, toZ]);
if (route.status !== "ok") throw new Error(`No route: ${route.status}`);
console.log(`route ${route.lengthM} m, ${route.points.length} points`);
// Start on the route's first point, facing along it.
const [a, b] = route.points;
await qa(
  ([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true),
  [a.x, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z))],
);
await page.waitForTimeout(1500);
await qa(([p, s]) => window.__lisboaQA.autopilot(p, s, 1.6), [route.points, speed]);
const samples = [];
const started = Date.now();
let lastShot = -60;
let stalled = 0;
let lastIndex = -1;
let unsticks = 0;
const limitS = Number(process.env.LISBOA_DRIVE_LIMIT ?? 1500);
for (;;) {
  await page.waitForTimeout(2000);
  const t = (Date.now() - started) / 1000;
  const s = await qa(() => {
    const q = window.__lisboaQA;
    const car = q.car;
    return {
      ...car,
      ground: q.height(car.x, car.z),
      index: q.autopilotIndex,
      recoveries: q.recoveries,
      district: document.querySelector("#game").dataset.district,
    };
  });
  samples.push({ t: +t.toFixed(1), ...s });
  if (t - lastShot >= 60) {
    lastShot = t;
    await page.screenshot({ path: `${out}/drive-${String(Math.round(t)).padStart(4, "0")}.png` });
  }
  stalled = s.index === lastIndex && Math.abs(s.speed) < 1 ? stalled + 2 : 0;
  lastIndex = s.index;
  if (s.index < 0 || s.index >= route.points.length - 2) break;
  // Wedged (against a wall or another car) for 12 s: B puts the car back on
  // the road, as a player would. Counted in the summary.
  if (stalled >= 12) {
    unsticks++;
    stalled = 0;
    console.log(`unstick ${unsticks} at ${s.x.toFixed(0)},${s.z.toFixed(0)} (index ${s.index})`);
    await page.screenshot({ path: `${out}/stuck-${unsticks}.png` });
    await page.keyboard.press("KeyB");
  }
  if (unsticks > 8 || t > limitS) break;
}
await page.screenshot({ path: `${out}/drive-end.png` });
const below = samples.filter((s) => s.ground !== undefined && s.y < s.ground - 2 && !s.onDeck);
const last = samples.at(-1);
const summary = {
  from: [fromX, fromZ],
  to: [toX, toZ],
  routeM: route.lengthM,
  seconds: last?.t,
  arrived: last ? last.index >= route.points.length - 2 : false,
  finalDistanceM: last ? +Math.hypot(last.x - toX, last.z - toZ).toFixed(1) : undefined,
  samples: samples.length,
  belowGroundSamples: below.length,
  minContacts: Math.min(...samples.map((s) => s.contacts)),
  recoveries: last?.recoveries,
  unsticks,
  impacts: last?.impacts,
  integrity: last?.integrity,
  maxSpeed: Math.max(...samples.map((s) => s.speed)),
  districts: [...new Set(samples.map((s) => s.district))],
  stoneShare: +(samples.filter((s) => s.surface === "stone").length / samples.length).toFixed(2),
  errors: errors.slice(0, 5),
};
console.log(JSON.stringify(summary, null, 1));
writeFileSync(`${out}/samples.json`, JSON.stringify(samples));
if (summaryPath) writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
await context.close();
await browser.close();
if (below.length) process.exit(2);
