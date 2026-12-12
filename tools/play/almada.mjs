import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { recordCanvas } from "./canvas-clip.mjs";
import { localGame } from "./local-game.mjs";
const output = process.argv[2] ?? ".cache/play/almada";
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
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto(origin + "/?world=lisbon&qa=1&traffic=0&gfx=balanced&hour=15");
    await page.waitForFunction(() => window.__lisboaQA?.bridgePath, null, { timeout: 90000 });
    const path = await page.evaluate(async (short) => {
      const qa = window.__lisboaQA;
      const deck = await qa.bridgePath();
      const route = deck.slice(short ? -32 : 2).map((p, i, points) => {
        const a = points[i - 1] ?? p,
          b = points[i + 1] ?? p,
          angle = Math.atan2(b.x - a.x, b.z - a.z);
        return { x: p.x - 5.5 * Math.cos(angle), z: p.z + 5.5 * Math.sin(angle), y: p.y };
      });
      const [p, q] = route;
      await qa.stageBridge(p.x, p.y, p.z, Math.atan2(p.x - q.x, p.z - q.z));
      // OSM A2 southbound ways 683823411 and 22635104.
      for (const end of [
        { x: -3338.87, z: 3173.01 },
        { x: -3326.5, z: 3393.6 },
        { x: -3316.5, z: 3481 },
      ]) {
        const a = route.at(-1),
          n = Math.ceil(Math.hypot(end.x - a.x, end.z - a.z) / 6);
        for (let i = 1; i <= n; i++)
          route.push({ x: a.x + ((end.x - a.x) * i) / n, z: a.z + ((end.z - a.z) * i) / n });
      }
      return route;
    }, process.argv.includes("--short"));
    await page.waitForTimeout(1400);
    const canvas = page.locator("#game canvas").first();
    const shot = (name) => canvas.screenshot({ path: join(output, name + ".jpg"), quality: 84 });
    await shot("start");
    const stop = await recordCanvas(page, canvas, join(output, "crossing.webm"), {
      fps: 12,
      bitrate: 720000,
    });
    const samples = [];
    try {
      await page.evaluate((path) => {
        const qa = window.__lisboaQA;
        window.crossing = { frames: 0, zero: 0, airborne: [], deck: 0, min: 4 };
        function check() {
          const stats = window.crossing;
          const car = qa.car;
          stats.frames++;
          stats.min = Math.min(stats.min, car.contacts);
          if (!car.contacts) {
            stats.zero++;
            if (stats.airborne.length < 25) stats.airborne.push(car.z);
          }
          if (car.onDeck) stats.deck++;
          requestAnimationFrame(check);
        }
        check();
        qa.autopilot(path, 21, 0);
      }, path);
      let last = Date.now(),
        best = -1;
      const shots = [
        [1100, "span"],
        [2880, "south"],
        [3100, "abutment"],
        [3300, "almada"],
      ].filter(([z]) => z > path[0].z);
      while (true) {
        const car = await page.evaluate(() => {
          const q = window.__lisboaQA;
          return {
            ...q.car,
            index: q.autopilotIndex,
            recoveries: q.recoveries,
            ground: q.height(q.car.x, q.car.z),
          };
        });
        samples.push(car);
        if (samples.length % 25 === 1)
          console.log(car.z, car.contacts, car.index, car.speed, car.recoveries);
        if (car.index > best) {
          last = Date.now();
          best = car.index;
        }
        if (shots.length && car.z > shots[0][0]) await shot(shots.shift()[1]);
        if (car.z > 3445) break;
        assert(Date.now() - last < 10000 && car.recoveries === 0, JSON.stringify(car));
        await page.waitForTimeout(180);
      }
    } finally {
      await stop();
    }
    const result = await page.evaluate(() => window.crossing);
    const last = samples.at(-1);
    await page.evaluate(async () => {
      const q = window.__lisboaQA;
      await q.teleport(-3090, 3270, 0, true);
      await q.view([-3120, 154, 3090], [-3036, 155, 3214]);
    });
    await page.waitForTimeout(900);
    await shot("cristo-rei");
    const height = await page.evaluate(() => window.__lisboaQA.height(-3036, 3214));
    await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      await qa.view(null);
      await qa.teleport(-3297, 3350, 0, true);
    });
    await page.waitForTimeout(1400);
    await page.keyboard.press("KeyM");
    await page.locator('[data-map="open"]').waitFor({ timeout: 60000 });
    const route = await page.evaluate(() => window.__lisboaQA.map.route);
    assert(route?.distanceM > 6000 && route.distanceM < 14000, "Route back across the Tagus");
    await page.screenshot({ path: join(output, "return.jpg"), quality: 88 });
    const report = { ...result, height, start: samples[0], last, route, errors };
    console.log(report);
    await writeFile(join(output, "crossing.json"), JSON.stringify(report, null, 2) + "\n");
    assert.equal(last.contacts, 4);
    assert.equal(last.recoveries, 0);
    assert.equal(result.zero, 0);
    assert(result.deck > 0);
    assert(height > 100 && height < 120);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
