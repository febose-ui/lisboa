import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { finished } from "node:stream/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { planCoastalDrive } from "./coastal-route.mjs";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/g4";
const closed = process.argv.includes("--closed-road");
const benchmark = process.argv.includes("--benchmark");
const video = process.argv.includes("--video");
const speed = Number(process.env.LISBOA_DRIVE_SPEED ?? 16);
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const samples = [];
const errors = [];
let path;
let streetNames;
let renderer;
let recording;
let page;
try {
  page = await browser.newPage({
    viewport: benchmark ? { width: 1440, height: 900 } : { width: 960, height: 540 },
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(
    `${origin}/?world=lisbon&gfx=${benchmark ? "balanced" : "fast"}${closed ? "&qa=1&traffic=0" : ""}`,
  );
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
  renderer = await page.evaluate(() => {
    const gl = document.querySelector("#game canvas").getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return extension
      ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
  });
  const route = await planCoastalDrive(page);
  path = route.points;
  streetNames = route.streets;
  const finish = path.at(-1);
  const { entry, offset } = route;
  console.log(`${renderer}\n${route.distance.toFixed(1)} m · ${streetNames.join(" → ")}`);
  await page.evaluate(
    ({ x, z, heading }) => window.__lisboaQA.teleport(x, z, heading, true),
    entry,
  );
  const canvas = page.locator("#game canvas").first();
  await canvas.screenshot({ path: join(output, "baixa.png") });
  if (video) {
    recording = createWriteStream(join(output, "baixa-belem.webm"));
    await page.exposeFunction(
      "writeCoastalClip",
      (bytes) =>
        new Promise((resolve, reject) => {
          recording.write(Buffer.from(bytes, "base64"), (error) =>
            error ? reject(error) : resolve(),
          );
        }),
    );
    await canvas.evaluate((element) => {
      const feed = element.captureStream(20);
      const recorder = new MediaRecorder(feed, {
        mimeType: "video/webm;codecs=vp8",
        videoBitsPerSecond: 1_800_000,
      });
      let written = Promise.resolve();
      recorder.ondataavailable = ({ data }) => {
        written = written.then(async () => {
          if (data.size === 0) return;
          const bytes = new Uint8Array(await data.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 8192)
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          await window.writeCoastalClip(btoa(binary));
        });
      };
      window.stopCoastalClip = () =>
        new Promise((resolve, reject) => {
          recorder.onstop = () => {
            for (const track of feed.getTracks()) track.stop();
            written.then(resolve, reject);
          };
          recorder.stop();
        });
      recorder.start(1500);
    });
  }
  if (benchmark) {
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      const times = [];
      let previous;
      function frame(now) {
        if (previous !== undefined) times.push(now - previous);
        previous = now;
        requestAnimationFrame(frame);
      }
      window.driveTimes = times;
      requestAnimationFrame(frame);
    });
  }
  await page.evaluate(
    ({ path, speed, offset }) => window.__lisboaQA.autopilot(path, speed, offset),
    { path, speed, offset },
  );
  const startTime = performance.now();
  let latestProgress = startTime;
  let bestIndex = 0;
  let crossedAlcantara = false;
  for (;;) {
    const sample = await page.evaluate(() => {
      const qa = window.__lisboaQA;
      const car = qa.car;
      return {
        ...car,
        ground: qa.height(car.x, car.z),
        index: qa.autopilotIndex,
        recoveries: qa.recoveries,
        traffic: qa.trafficVehicles.length,
        wanted: qa.police?.level,
        mode: document.querySelector("#game").dataset.mode,
      };
    });
    const elapsed = performance.now() - startTime;
    samples.push({ seconds: +(elapsed / 1000).toFixed(2), ...sample });
    if (closed) assert.equal(sample.traffic, 0);
    assert.equal(sample.mode, "vehicle");
    assert.equal(sample.recoveries, 0, "The fall-through watchdog moved the car");
    assert(
      sample.ground !== undefined && sample.y > sample.ground - 0.6,
      "Lost the ground under the car",
    );
    assert(sample.integrity > 0, "The car was wrecked");
    if (sample.index > bestIndex) {
      bestIndex = sample.index;
      latestProgress = performance.now();
    }
    if (!crossedAlcantara && sample.x < -3200) {
      await canvas.screenshot({ path: join(output, "alcantara.png") });
      crossedAlcantara = true;
    }
    if (samples.length % 50 === 1)
      console.log(
        `${(elapsed / 1000).toFixed(0)}s · ${sample.index}/${path.length} · (${sample.x}, ${sample.z}) · ${sample.speed} m/s · ${sample.contacts} tyres`,
      );
    if (
      sample.index >= path.length - 2 &&
      Math.hypot(sample.x - finish.x, sample.z - finish.z) < 24
    )
      break;
    assert(performance.now() - latestProgress < 20_000, "Car made no progress for 20 seconds");
    assert(elapsed < 780_000, "Coastal drive timed out");
    await page.waitForTimeout(330);
  }
  if (benchmark) {
    const intervals = await page.evaluate(() => window.driveTimes);
    const sorted = [...intervals].sort((a, b) => a - b);
    const percentile = (p) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(2);
    let elapsedMs = 0;
    const hitches = [];
    for (const interval of intervals) {
      elapsedMs += interval;
      if (interval <= 50) continue;
      const nearest =
        samples.find((sample) => sample.seconds * 1000 >= elapsedMs) ?? samples.at(-1);
      hitches.push({
        seconds: +(elapsedMs / 1000).toFixed(2),
        ms: +interval.toFixed(2),
        x: nearest.x,
        z: nearest.z,
      });
    }
    const summary = {
      renderer,
      speed,
      closed,
      video,
      distance: route.distance,
      frames: intervals.length,
      seconds: +(intervals.reduce((sum, n) => sum + n, 0) / 1000).toFixed(2),
      p95: percentile(0.95),
      p99: percentile(0.99),
      max: percentile(1),
      over50: intervals.filter((n) => n > 50).length,
      hitches,
      zeroContacts: samples.filter((s) => !s.contacts).length,
      recoveries: samples.at(-1).recoveries,
      errors,
    };
    console.log(summary);
    await writeFile(join(output, "frames.json"), JSON.stringify(summary, null, 2));
    await writeFile(join(output, "intervals.json"), JSON.stringify(intervals));
  }
  await canvas.screenshot({ path: join(output, "belem.png") });
  assert.deepEqual(errors, []);
  console.log(`Arrived in Belém with zero recoveries across ${samples.length} samples`);
} finally {
  try {
    if (recording) {
      await page.evaluate(() => window.stopCoastalClip?.());
      recording.end();
      await finished(recording);
    }
  } finally {
    await browser.close();
    await writeFile(
      join(output, "coastal-drive.json"),
      JSON.stringify({ renderer, streetNames, path, samples, errors }, null, 2),
    );
  }
}
