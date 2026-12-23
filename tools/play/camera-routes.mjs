// R13.5 camera route metrics: drive the frozen routes in tools/play/camera-routes.json
// with the QA autopilot in a closed city and record camera jerk, wall-clip
// frames and horizon pitch variance from a per-frame camera trace.
//   LISBOA_PORT=5291 node tools/play/camera-routes.mjs <out-dir> [--label=final]
//     [--routes=river,alfama,chiado] [--strip] [--gfx=high]
// Writes <out-dir>/<label>.json. --strip also drives the first 20 s of every
// route again and saves 10 frames per route (one every 2 s) for a contact sheet.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";
import { routeMetrics } from "./camera-metrics.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const output = args.find((arg) => !arg.startsWith("--")) ?? ".cache/play/camera-routes";
const label = flag("label", "final");
const gfx = flag("gfx", "high");
const wanted = flag("routes", "river,alfama,chiado").split(",");
const strip = args.includes("--strip");
const SPEED = { river: 22, alfama: 7, chiado: 11 };
// Metres right of the centreline. Alfama facades crowd the mapped centreline
// on the Limoeiro bend, so that drive holds 1.2 m to the left (traffic is off).
const OFFSET = { alfama: -1.2 };
const { routes } = JSON.parse(await readFile("tools/play/camera-routes.json", "utf8"));
await mkdir(output, { recursive: true });

const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim();
const dirty = execFileSync("git", ["status", "--porcelain"]).toString().trim().length > 0;

await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  const errors = [];
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.routeWebSocket("**/*", () => {});
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const browserVersion = browser.version();
    // A fresh page per drive: a car wrecked on one route must not start the next.
    const start = async (route) => {
      await page.goto(`${origin}/?world=lisbon&qa=1&cameraAudit=1&traffic=0&hour=15&gfx=${gfx}`);
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.state === "ready",
        null,
        { timeout: 180000 },
      );
      const [a, b] = route.points;
      await page.evaluate(
        ([x, z, heading]) => window.__lisboaQA.teleport(x, z, heading, true),
        [a.x, a.z, Math.atan2(a.x - b.x, a.z - b.z)],
      );
      await page.waitForTimeout(2500);
    };
    for (const route of routes.filter(({ name }) => wanted.includes(name))) {
      await start(route);
      const speed = SPEED[route.name] ?? 12;
      const offset = OFFSET[route.name] ?? 0;
      const limitMs = Math.max(60000, (route.distanceM / speed) * 2600);
      const run = await page.evaluate(
        async ({ points, speed, offset, limitMs }) => {
          const qa = window.__lisboaQA;
          qa.traceCamera(true);
          qa.autopilot(points, speed, offset);
          const begin = performance.now();
          while (qa.autopilotIndex >= 0 && qa.autopilotIndex < points.length - 3) {
            if (performance.now() - begin > limitMs) break;
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          const reached = qa.autopilotIndex;
          qa.autopilot(null);
          const trace = qa.traceCamera(false);
          return { trace, reached, recoveries: qa.recoveries, car: qa.car };
        },
        { points: route.points, speed, offset, limitMs },
      );
      const metrics = routeMetrics(run.trace);
      const row = {
        route: route.name,
        label: route.label,
        distanceM: route.distanceM,
        autopilotSpeedMps: speed,
        autopilotOffsetM: offset,
        completed: run.reached >= route.points.length - 3,
        reachedPoint: run.reached,
        points: route.points.length,
        recoveries: run.recoveries,
        ...metrics,
      };
      results.push(row);
      await writeFile(
        join(output, `${label}-${route.name}-trace.json`),
        JSON.stringify(run.trace) + "\n",
      );
      console.log(JSON.stringify(row));
      if (strip) {
        await start(route);
        await page.evaluate(
          ({ points, speed, offset }) => window.__lisboaQA.autopilot(points, speed, offset),
          { points: route.points, speed, offset },
        );
        const canvas = page.locator("#game canvas").first();
        const began = Date.now();
        for (let i = 0; i < 10; i++) {
          const due = began + i * 2000;
          await page.waitForTimeout(Math.max(0, due - Date.now()));
          await canvas.screenshot({
            path: join(output, `${label}-${route.name}-${String(i).padStart(2, "0")}.jpg`),
            type: "jpeg",
            quality: 85,
          });
        }
        await page.evaluate(() => window.__lisboaQA.autopilot(null));
      }
    }
    const report = {
      tool: "tools/play/camera-routes.mjs",
      label,
      commit,
      worktreeClean: !dirty,
      origin,
      gfx,
      viewport: "1280x720",
      browser: `Chromium ${browserVersion} (ANGLE Metal)`,
      hardware: `${cpus()[0]?.model ?? "unknown"} × ${cpus().length}`,
      date: new Date().toISOString(),
      routes: results,
      errors,
    };
    await writeFile(join(output, `${label}.json`), JSON.stringify(report, null, 2) + "\n");
    if (errors.length) throw new Error(errors.join("\n"));
  } finally {
    await browser.close();
  }
});
