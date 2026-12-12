// Living-city soak (R7 C9): node tools/play/soak-lisbon.mjs [minutes=10] [output-directory]
// Runs the real Lisbon build headless for the given wall-clock minutes, moving
// through eight districts at different hours. Every two seconds it samples
// traffic, pedestrians and the frame counter, and fails on a deadlock: a traffic
// vehicle that has not moved for 90 s, a walker stuck in place for 60 s, the
// frame loop stalling or a page error. A viewport screenshot closes each stop.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const minutes = Number(process.argv[2] ?? 10);
const output = process.argv[3];
const STUCK_VEHICLE_S = 90;
const STUCK_WALKER_S = 60;
const SAMPLE_MS = 2000;

// Name, x, z, heading, hour: rush hour in Baixa, tuk-tuks and buskers in
// Alfama, lunch scooters in Chiado, the evening commute at Cais do Sodré and
// the night in Bairro Alto.
const stops = [
  ["praca-rush", -11, 34, 0.135, 8.6],
  ["baixa-morning", -104, -330, 3.0, 10],
  ["alfama-afternoon", 328, -160, 2.9, 15],
  ["chiado-lunch", -470, -330, 1.5, 13],
  ["cais-evening", -700, 40, -1.4, 18.4],
  ["bairro-alto-night", -760, -560, 1.2, 23.6],
  ["cais-late", -700, 40, 1.4, 1.2],
  ["belem-morning", -6845, 1686, 2.45, 11],
];

const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const report = { minutes, stops: [], failures: [], errors: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  if (process.env.LISBOA_NO_HMR)
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  page.on("pageerror", (error) => report.errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") report.errors.push(message.text());
  });
  await page.goto(`${origin}/?world=lisbon&qa=1&hour=8.6`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 180000,
    },
  );
  if (output) await mkdir(output, { recursive: true });
  const stopMs = (minutes * 60000) / stops.length;
  const t0 = Date.now();
  for (const [name, x, z, heading, hour] of stops) {
    await page.evaluate(
      async ([x, z, heading, hour]) => {
        await window.__lisboaQA.teleport(x, z, heading, false);
        window.__lisboaQA.setHour(hour);
      },
      [x, z, heading, hour],
    );
    const still = new Map();
    const walkers = new Map();
    const stats = {
      name,
      hour,
      samples: 0,
      vehicles: { max: 0, sum: 0, types: {} },
      pedestrians: { max: 0, sum: 0 },
      buskersPlaying: 0,
      riverGulls: 0,
      longestStillS: 0,
      longestWalkerStuckS: 0,
      frames: 0,
    };
    const started = Date.now();
    let lastFrame = await page.evaluate(() =>
      Number(document.querySelector("#game")?.dataset.frame),
    );
    while (Date.now() - started < stopMs) {
      await page.waitForTimeout(SAMPLE_MS);
      const sample = await page.evaluate(() => {
        const qa = window.__lisboaQA;
        return {
          frame: Number(document.querySelector("#game")?.dataset.frame),
          vehicles: qa.trafficVehicles.map(({ id, type, position, speedMps, waitReason }) => ({
            id,
            type,
            x: position.x,
            z: position.z,
            speed: speedMps,
            waitReason,
          })),
          // Only people within the simulated radius: the Praça's life pauses
          // beyond 420 m by design, so far walkers are frozen, not stuck.
          walkers: qa.pedestrians
            .filter((person) => person.activity === "walk" || person.activity === "react")
            .filter(({ position }) => {
              const [x, z] = (document.querySelector("#game")?.dataset.position ?? "0,0")
                .split(",")
                .map(Number);
              return Math.hypot(position.x - x, position.z - z) < 200;
            })
            .map(({ id, position }) => ({ id, x: position.x, z: position.z })),
          pedestrians: qa.pedestrians.length,
          buskers: qa.buskers.filter((spot) => spot.playing).length,
          gulls: qa.riverGulls,
        };
      });
      const dt = SAMPLE_MS / 1000;
      // Skip the first samples after a teleport while tiles stream in.
      const settled = Date.now() - started > 8000;
      stats.samples++;
      assert.ok(sample.frame > lastFrame, `${name}: the frame loop stalled at ${sample.frame}`);
      stats.frames += sample.frame - lastFrame;
      lastFrame = sample.frame;
      stats.vehicles.max = Math.max(stats.vehicles.max, sample.vehicles.length);
      stats.vehicles.sum += sample.vehicles.length;
      stats.pedestrians.max = Math.max(stats.pedestrians.max, sample.pedestrians);
      stats.pedestrians.sum += sample.pedestrians;
      stats.buskersPlaying = Math.max(stats.buskersPlaying, sample.buskers);
      stats.riverGulls = Math.max(stats.riverGulls, sample.gulls);
      const seen = new Set();
      for (const vehicle of sample.vehicles) {
        seen.add(vehicle.id);
        stats.vehicles.types[vehicle.type] = (stats.vehicles.types[vehicle.type] ?? 0) + 1;
        const prior = still.get(vehicle.id);
        const moved = !prior || Math.hypot(vehicle.x - prior.x, vehicle.z - prior.z) > 0.5;
        const entry = moved
          ? { x: vehicle.x, z: vehicle.z, seconds: 0, reason: vehicle.waitReason }
          : { ...prior, seconds: prior.seconds + dt, reason: vehicle.waitReason };
        still.set(vehicle.id, entry);
        if (settled) stats.longestStillS = Math.max(stats.longestStillS, entry.seconds);
        if (entry.seconds >= STUCK_VEHICLE_S && !entry.reported) {
          entry.reported = true;
          report.failures.push(
            `${name}: ${vehicle.type} ${vehicle.id} still for ${entry.seconds.toFixed(0)} s at (${vehicle.x.toFixed(1)}, ${vehicle.z.toFixed(1)}), waiting on ${vehicle.waitReason ?? "nothing"}`,
          );
        }
      }
      for (const id of still.keys()) if (!seen.has(id)) still.delete(id);
      const walking = new Set();
      for (const person of sample.walkers) {
        walking.add(person.id);
        const prior = walkers.get(person.id);
        const moved = !prior || Math.hypot(person.x - prior.x, person.z - prior.z) > 0.4;
        const entry = moved
          ? { x: person.x, z: person.z, seconds: 0 }
          : { ...prior, seconds: prior.seconds + dt };
        walkers.set(person.id, entry);
        if (settled) stats.longestWalkerStuckS = Math.max(stats.longestWalkerStuckS, entry.seconds);
        if (entry.seconds >= STUCK_WALKER_S && !entry.reported) {
          entry.reported = true;
          report.failures.push(
            `${name}: walker ${person.id} stuck for ${entry.seconds.toFixed(0)} s at (${person.x.toFixed(1)}, ${person.z.toFixed(1)})`,
          );
        }
      }
      for (const id of walkers.keys()) if (!walking.has(id)) walkers.delete(id);
    }
    stats.vehicles.mean = +(stats.vehicles.sum / Math.max(1, stats.samples)).toFixed(1);
    stats.pedestrians.mean = +(stats.pedestrians.sum / Math.max(1, stats.samples)).toFixed(1);
    delete stats.vehicles.sum;
    delete stats.pedestrians.sum;
    if (output)
      await page
        .locator("canvas")
        .first()
        .screenshot({ path: join(output, `${name}.png`) });
    report.stops.push(stats);
    console.log(
      `${name} ${String(hour).padStart(4)}h  cars ${stats.vehicles.mean}/${stats.vehicles.max}  people ${stats.pedestrians.mean}/${stats.pedestrians.max}  buskers ${stats.buskersPlaying}  gulls ${stats.riverGulls}  longest still ${stats.longestStillS.toFixed(0)} s  walker ${stats.longestWalkerStuckS.toFixed(0)} s  fps ${(stats.frames / (stopMs / 1000)).toFixed(0)}`,
    );
  }
  report.wallSeconds = Math.round((Date.now() - t0) / 1000);
  if (output) await writeFile(join(output, "soak.json"), JSON.stringify(report, null, 2));
  console.log(
    `soak ${report.wallSeconds} s, ${report.failures.length} failures, ${report.errors.length} page errors`,
  );
  for (const failure of report.failures) console.log(`  FAIL ${failure}`);
  for (const error of report.errors.slice(0, 10)) console.log(`  ERROR ${error}`);
  assert.equal(report.errors.length, 0, "page errors during the soak");
  assert.equal(report.failures.length, 0, "deadlocks during the soak");
} finally {
  await browser.close();
}
