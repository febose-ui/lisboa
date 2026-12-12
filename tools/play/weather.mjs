import assert from "node:assert/strict";
import { mkdir, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";
import { recordCanvas } from "./canvas-clip.mjs";

const output = process.argv[2] ?? ".cache/play/weather";
const seconds = Number(process.argv.find((arg) => arg.startsWith("--seconds="))?.slice(10) ?? 1800);
assert(Number.isFinite(seconds) && seconds >= 40 && seconds <= 86400);
await mkdir(output, { recursive: true });
const evidence = { seconds, errors: [], shots: [], samples: [] };
const source = join(output, "weather.webm");
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
    page.on("pageerror", (error) => evidence.errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") evidence.errors.push(message.text());
    });
    await page.goto(
      origin + "/?world=lisbon&qa=1&weather=auto&hour=14&gfx=balanced&daySeconds=" + seconds,
    );
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
    const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
    await page.evaluate(async () => window.__lisboaQA.teleport(-11, 34, 0, true));
    await page.addScriptTag({ path: "tools/perf/overlay.js" });
    await page.evaluate(() => window.LisboaPerf.start());
    await page.addStyleTag({
      content:
        "#lisboa-perf-overlay, #game .hud button, #game .hud select {display:none!important}",
    });
    const stop = await recordCanvas(page, canvas, source, {
      fps: seconds >= 300 ? 2 : 10,
      bitrate: 520000,
    });
    const start = Date.now();
    // One initial setup, then no time or weather overrides throughout recording.
    const schedule = [
      [0.04, "clear", "square"],
      [0.126, "haze", "square"],
      [0.208, "rain", "square"],
      [0.242, "windscreen", "car"],
      [0.304, "storm", "chase"],
      [0.405, "wet", "chase"],
      [0.505, "night", "square"],
      [0.666, "fog", "river"],
      [0.78, "morning", "river"],
      [0.94, "noon", "square"],
    ];
    let next = 0,
      viewpoint,
      lastSample = -Infinity;
    try {
      while (true) {
        const now = Date.now() - start;
        const day = await page.evaluate(() =>
          Number(document.querySelector("#game").dataset.weatherDay),
        );
        assert(Number.isFinite(day), "Missing QA weather timeline");
        const [at, name, view] = schedule[next] ?? [];
        const take = name && day >= at;
        if (view && view !== viewpoint && day >= at - 0.017) {
          await page.evaluate(async (view) => {
            const qa = window.__lisboaQA;
            const car = qa.car;
            if (view === "square")
              await qa.view(
                [-14, qa.height(-14, 21) + 2.45, 21],
                [-6, qa.height(-6, -68) + 4.2, -68],
              );
            if (view === "car")
              await qa.view(
                [car.x + 1.35, car.y + 1.22, car.z - 2.8],
                [car.x, car.y + 0.6, car.z - 0.42],
              );
            if (view === "chase") await qa.view(null);
            if (view === "river") await qa.view([-22, 5.2, 128], [-58, 1.65, 195]);
          }, view);
          viewpoint = view;
        }
        if (take || now - lastSample >= Math.min(seconds * 60, 15000)) {
          const row = await page.evaluate(() => {
            const stats = window.LisboaPerf.snapshot();
            const d = document.querySelector("#game").dataset;
            return {
              elapsedDay: +d.weatherDay,
              hour: +window.__lisboaQA.hour.toFixed(3),
              front: d.front,
              rain: +d.rain,
              wetness: +d.wetness,
              umbrellas: +d.umbrellas,
              wipers: +d.wipers,
              pedestrians: +d.pedestrians,
              fps: stats.fps,
              frames: stats.frames,
              p95: +stats.frameTimeMs.p95.toFixed(1),
              draws: Math.round(stats.drawCallsPerFrame),
              triangles: Math.round(stats.trianglesPerFrame),
              gpu: stats.renderer,
              quality: d.graphics,
            };
          });
          lastSample = now;
          evidence.samples.push({ atMs: now, ...row });
          if (take) {
            await canvas.screenshot({ path: join(output, name + ".jpg"), quality: 90 });
            evidence.shots.push({ name, ...row });
            console.log(name, row.hour, row.front, row.umbrellas, row.wipers, row.fps);
            next++;
          }
        }
        if (now >= seconds * 1000 && day >= 1) break;
        assert(now < seconds * 1500 + 30000, "Simulation stalled");
        assert.deepEqual(evidence.errors, []);
        await page.waitForTimeout(Math.min(1000, Math.max(100, seconds * 3)));
      }
    } finally {
      evidence.durationMs = Date.now() - start;
      await stop();
    }
    evidence.bytes = (await stat(source)).size;
    evidence.averageFps = +(
      ((await page.evaluate(() => window.LisboaPerf.snapshot().frames)) * 1000) /
      evidence.durationMs
    ).toFixed(2);
    if (seconds >= 300) {
      // Keep the full interval as evidence. Optionally remux at 12× without re-encoding.
      const fast = spawnSync("ffmpeg", [
        "-loglevel",
        "error",
        "-y",
        "-itsscale",
        "0.08333333",
        "-i",
        source,
        "-an",
        "-c",
        "copy",
        join(output, "time-lapse.webm"),
      ]);
      evidence.timeLapse = fast.status === 0;
    }
    console.log(
      "Recording",
      evidence.durationMs,
      "ms,",
      evidence.averageFps,
      "fps,",
      evidence.bytes,
      "bytes",
    );
    assert(evidence.bytes > 10000);
    assert.deepEqual(evidence.errors, []);
    assert.equal(next, schedule.length);
    for (const front of ["clear", "haze", "rain", "storm", "fog", "cloudy"])
      assert(
        evidence.samples.some((row) => row.front === front),
        "Missing " + front,
      );
    assert(
      evidence.samples.some((row) => row.umbrellas > 0 && row.wipers >= 3 && row.wetness > 0.1),
      "Missing rain response",
    );
    assert(evidence.samples.some((row) => row.hour >= 22 || row.hour < 5));
    assert.equal(evidence.samples.at(-1).umbrellas, 0);
    assert.equal(evidence.samples.at(-1).wipers, 0);
  } finally {
    await browser.close();
    await writeFile(join(output, "weather.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
});
