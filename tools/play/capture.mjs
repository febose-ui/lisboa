import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, stat, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { recordCanvas } from "./canvas-clip.mjs";
import { localGame } from "./local-game.mjs";

const fps = 30;
const credit = "Map data © OpenStreetMap contributors. See ASSETS.md for credits.";

// MediaRecorder writes a live WebM without a duration or seek index. When
// FFmpeg is installed, add these and a credit without re-encoding any frames.
// Keep the original recording on machines with only Node and Chromium.
async function indexCapture(file) {
  const temp = resolve(file) + "." + process.pid + ".webm";
  try {
    const result = spawnSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-nostdin",
        "-n",
        "-i",
        resolve(file),
        "-map",
        "0:v:0",
        "-c",
        "copy",
        "-r",
        String(fps),
        "-metadata",
        "title=LISBOA · Praça do Comércio",
        "-metadata",
        "comment=" + credit,
        temp,
      ],
      { encoding: "utf8" },
    );
    if (result.status !== 0) {
      console.warn(
        "Keeping the browser's live WebM without an index.",
        result.error?.message ?? result.stderr,
      );
      return;
    }
    await rename(temp, file);
    console.log("Added WebM duration, seek index and map credit with FFmpeg.");
  } finally {
    await rm(temp, { force: true });
  }
}

// A single travelling shot from the Tagus to the square, orbiting D. José I
// before rising above the arcades. Positions are metres in Lisbon game space.
const file = process.argv[2] ?? "test-results/capture/lisboa.webm";
await mkdir(dirname(file), { recursive: true });
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  const errors = [];
  let finish;
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    // A shared Vite server may reload while a long take is recording.
    await page.routeWebSocket("**/*", () => {});
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await page.goto(origin + "/?world=lisbon&qa=1&gfx=balanced&hour=9");
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.state === "ready",
      null,
      { timeout: 120000 },
    );
    await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      // Each knot gives eye, point of interest, then local hour.
      const keys = [
        [65, 34, 205, 0, 10, 5, 9],
        [33, 18, 111, -4, 11, -4, 10],
        [-7, 10, 56, 1, 11, 6, 12],
        [-19, 9, 24, 2.62, 11, 10.39, 14],
        [-12, 13, -4, 2.62, 12, 10.39, 16],
        [15, 14, -7, 2.62, 12, 10.39, 18],
        [29, 11, 16, 2.62, 11, 10.39, 19.5],
        [12, 16, 49, -10, 11, -35, 20.5],
        [-19, 42, 96, -18, 13, -55, 21.7],
        [-45, 78, 146, -22, 15, -78, 23],
      ];
      const eye = keys[0].slice(0, 3),
        look = keys[0].slice(3, 6);
      await qa.view(eye, look);
      window.runShot = () =>
        new Promise((resolve) => {
          const start = performance.now();
          let frames = 0;
          function frame(now) {
            const u = Math.min(1, Math.max(0, (now - start) / 60000));
            const t = u * (keys.length - 1);
            const i = Math.min(Math.floor(t), keys.length - 2),
              s = t - i;
            const value = (k) => {
              const a = keys[Math.max(0, i - 1)][k],
                b = keys[i][k],
                c = keys[i + 1][k],
                d = keys[Math.min(i + 2, keys.length - 1)][k];
              return (
                b +
                0.5 * s * (c - a + s * (2 * a - 5 * b + 4 * c - d + s * (3 * b - 3 * c + d - a)))
              );
            };
            for (let k = 0; k < 3; k++) {
              eye[k] = value(k);
              look[k] = value(k + 3);
            }
            qa.setHour(value(6));
            frames++;
            if (u === 1) resolve(frames);
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        });
    });
    await page.waitForTimeout(1400);
    finish = await recordCanvas(page, page.locator("#game canvas").first(), file, {
      fps,
      bitrate: 5200000,
    });
    const frames = await page.evaluate(() => window.runShot());
    assert.deepEqual(errors, []);
    console.log(`Rendered ${frames} animation frames in 60 s`);
  } finally {
    try {
      await finish?.();
    } finally {
      await browser.close();
    }
  }
  await indexCapture(file);
  const bytes = (await stat(file)).size;
  assert.ok(bytes > 10000, "Empty canvas recording");
  console.log(`Saved ${file} (${bytes} bytes). ${credit}`);
});
