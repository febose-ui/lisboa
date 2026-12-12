import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";

const output = process.argv.slice(2).find((arg) => arg !== "--views") ?? ".cache/play/ferry";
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
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(90000);
    if (process.env.LISBOA_NO_HMR)
      await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto(origin + "/?world=lisbon&qa=1");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
    await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      await qa.teleport(-801, 269, 0);
      if (!(await qa.advanceTransit("ferry-cacilhas", "cais-do-sodre", "cacilhas")))
        throw new Error("Missing ferry at Cais do Sodré");
    });
    await page.waitForFunction(() => window.__lisboaQA.transit?.offer?.includes("Cacilhas"), null, {
      timeout: 10000,
    });
    await page.keyboard.press("KeyF", { delay: 95 });
    await page.waitForFunction(() => window.__lisboaQA.transit?.ride?.label.includes("Ferry"));
    const start = await page.evaluate(() => window.__lisboaQA.transit.ride);
    // Watch actual departure before advancing the service through the longer crossing.
    await page.waitForFunction((z) => window.__lisboaQA.transit.ride.z > z + 24, start.z);
    const departed = await page.evaluate(() => window.__lisboaQA.transit.ride);
    const canvas = page.locator("#game canvas").first();
    await canvas.screenshot({ path: join(output, "crossing.jpg") });
    const metrics = [];
    const switchView = async (label) => {
      await page.keyboard.press("KeyQ", { delay: 95 });
      await page.waitForFunction(
        (label) => document.querySelector("#controls")?.textContent?.includes(label),
        label,
        { timeout: 5000 },
      );
    };
    await switchView("exterior view");
    await canvas.screenshot({ path: join(output, "bow.jpg") });
    await switchView("bow view");
    await page.waitForTimeout(1000);
    if (process.argv.includes("--views")) {
      await page.addScriptTag({ path: "tools/perf/overlay.js" });
      await page.evaluate(() => window.LisboaPerf.start());
      await page.addStyleTag({ content: "#lisboa-perf-overlay{display:none!important}" });
      await page.waitForFunction((z) => window.__lisboaQA.transit.ride.z > z + 145, start.z);
      async function sample() {
        await page.evaluate(() => window.LisboaPerf.reset());
        await page.waitForTimeout(1700);
        metrics.push(
          await page.evaluate(() => {
            const stats = window.LisboaPerf.snapshot();
            return {
              hour: window.__lisboaQA.hour,
              quality: document.querySelector("#game").dataset.graphics,
              renderer: stats.renderer,
              fps: stats.fps,
              p95: +stats.frameTimeMs.p95.toFixed(1),
              draws: Math.round(stats.drawCallsPerFrame),
              triangles: Math.round(stats.trianglesPerFrame),
            };
          }),
        );
      }
      await sample();
      await canvas.screenshot({ path: join(output, "underway.jpg") });
      await page.evaluate(() => window.__lisboaQA.setHour(23));
      await sample();
      await canvas.screenshot({ path: join(output, "night.jpg") });
    }
    const arrival = await page.evaluate(() =>
      window.__lisboaQA.advanceTransit("ferry-cacilhas", "cacilhas"),
    );
    assert.ok(arrival?.position.z > 2000);
    await page.waitForFunction(() => window.__lisboaQA.transit.ride?.canAlight);
    await page.keyboard.press("KeyF", { delay: 95 });
    await page.waitForFunction(() => document.querySelector("#game").dataset.mode === "on-foot");
    const landed = await page.evaluate(() => window.__lisboaQA.player.position);
    assert.ok(Math.hypot(landed.x + 985, landed.z - 2150) < 30, JSON.stringify(landed));
    await canvas.screenshot({ path: join(output, "arrival.jpg") });
    assert.deepEqual(errors, []);
    await writeFile(
      join(output, "ferry.json"),
      JSON.stringify({ start, departed, arrival, landed, metrics, errors }, null, 2) + "\n",
    );
    console.log("Boarded at Cais do Sodré, sailed and landed in Cacilhas");
  } finally {
    await browser.close();
  }
});
