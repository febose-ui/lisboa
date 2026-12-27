// R10 foot-slide check: hold real walk and run controls on the open Praça do
// Comércio, trace both ankle bones every presented frame and measure how far
// each planted foot drifts during the gait's stance interval.
//   LISBOA_PORT=5291 node tools/play/foot-slide.mjs [out-dir] [--seconds=10]
// Writes <out-dir>/foot-slide.json. Acceptance: max drift < 2 cm.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";
import { footSlide } from "./stance-metrics.mjs";
import { recordCanvas } from "./canvas-clip.mjs";

const args = process.argv.slice(2);
const output = args.find((arg) => !arg.startsWith("--")) ?? ".cache/play/foot-slide";
const seconds = Number(args.find((arg) => arg.startsWith("--seconds="))?.split("=")[1] ?? 10);
const strip = args.find((arg) => arg.startsWith("--strip="))?.split("=")[1];
const LIMIT_CM = 2;
await mkdir(output, { recursive: true });

await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.routeWebSocket("**/*", () => {});
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto(origin + "/?world=lisbon&qa=1&gfx=high&hour=15&traffic=0");
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.state === "ready",
      null,
      { timeout: 180000 },
    );
    const runs = [];
    // Open paving south-west of the statue; heading 0 walks towards -Z.
    for (const [clip, x, z, heading, duration] of [
      ["walk", -40, 60, Math.PI / 2, seconds],
      ["run", -40, 90, Math.PI / 2, Math.min(seconds, 8)],
    ]) {
      await page.evaluate(
        ([x, z, heading]) => window.__lisboaQA.teleport(x, z, heading),
        [x, z, heading],
      );
      await page.waitForTimeout(1500);
      const before = await page.evaluate(() => window.__lisboaQA.player.position);
      if (clip === "run") await page.keyboard.down("ShiftLeft");
      await page.keyboard.down("KeyW");
      // Let the start blend settle, then trace steady locomotion.
      await page.waitForTimeout(800);
      await page.evaluate(() => window.__lisboaQA.traceFeet(true));
      await page.waitForTimeout(duration * 1000);
      const trace = await page.evaluate(() => window.__lisboaQA.traceFeet(false));
      await page.keyboard.up("KeyW");
      await page.keyboard.up("ShiftLeft");
      const after = await page.evaluate(() => window.__lisboaQA.player.position);
      const traced = trace.reduce((sum, row) => sum + row[0], 0);
      const metres = Math.hypot(after.x - before.x, after.z - before.z);
      const slide = footSlide(trace);
      const row = {
        clip,
        frames: trace.length,
        seconds: +traced.toFixed(2),
        metres: +metres.toFixed(2),
        ...slide,
        maxDriftCm: Math.max(slide.left.driftCmMax ?? Infinity, slide.right.driftCmMax ?? Infinity),
      };
      runs.push(row);
      console.log(JSON.stringify(row));
      await writeFile(join(output, `${clip}-trace.json`), JSON.stringify(trace) + "\n");
    }
    if (strip) {
      // Side-on 60 fps clip of a steady walk for the R10 contact strip.
      await mkdir(strip, { recursive: true });
      await page.evaluate(async () => {
        const qa = window.__lisboaQA;
        await qa.teleport(-36, 60, Math.PI / 2);
        const y = qa.height(-44, 60);
        await qa.view([-44, y + 0.95, 55.2], [-44, y + 0.75, 60]);
      });
      await page.waitForTimeout(1500);
      const canvas = page.locator("#game canvas").first();
      const stop = await recordCanvas(page, canvas, join(strip, "walk-side.webm"), {
        fps: 60,
        bitrate: 12_000_000,
      });
      await page.keyboard.down("KeyW");
      await page.waitForTimeout(6000);
      await page.keyboard.up("KeyW");
      await stop();
    }
    const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim();
    const dirty = execFileSync("git", ["status", "--porcelain"]).toString().trim().length > 0;
    const report = {
      tool: "tools/play/foot-slide.mjs",
      commit,
      worktreeClean: !dirty,
      browser: `Chromium ${browser.version()} (ANGLE Metal)`,
      hardware: `${cpus()[0]?.model ?? "unknown"} × ${cpus().length}`,
      viewport: "1280x720",
      gfx: "high",
      limitCm: LIMIT_CM,
      date: new Date().toISOString(),
      runs,
      errors,
    };
    await writeFile(join(output, "foot-slide.json"), JSON.stringify(report, null, 2) + "\n");
    assert.deepEqual(errors, []);
    for (const run of runs) {
      assert.ok(run.left.stances >= 4 && run.right.stances >= 4, `${run.clip}: too few stances`);
      assert.ok(run.maxDriftCm < LIMIT_CM, `${run.clip}: drift ${run.maxDriftCm} cm`);
    }
  } finally {
    await browser.close();
  }
});
