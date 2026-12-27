// R8.4 LOD-pop drive test: drive Avenida 24 de Julho at 80 km/h with the QA
// autopilot, read back every presented frame as 64 px tile luma means, and
// count one-frame steps above 8 % that neighbouring frames do not share.
//   LISBOA_PORT=5291 node tools/visual/lod-pop.mjs [out-dir] [--gfx=high]
//   --no-fade turns the tree cross-fade off (?lodFade=0) for comparison;
//   --trace also writes the raw tile trace.
// Writes <out-dir>/lod-pop[-nofade].json. Acceptance: zero one-frame steps
// above 8 % in any tile that a LOD switch touched on that frame (gatedEvents).
// bandEvents/allTileEvents count every one-frame step, including ones from
// near objects sweeping across a tile at speed, and are kept for context.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { localGame } from "../play/local-game.mjs";
import { gatedPopEvents, lodSwitchCounts, popEvents } from "./lod-pop-math.mjs";

const args = process.argv.slice(2);
const output = args.find((arg) => !arg.startsWith("--")) ?? ".cache/visual/lod-pop";
const gfx = args.find((arg) => arg.startsWith("--gfx="))?.split("=")[1] ?? "high";
const keepTrace = args.includes("--trace");
const noFade = args.includes("--no-fade");
const label = noFade ? "lod-pop-nofade" : "lod-pop";
const SPEED = 22.2; // 80 km/h
await mkdir(output, { recursive: true });
const { routes } = JSON.parse(await readFile("tools/play/camera-routes.json", "utf8"));
// Avenida 24 de Julho: the river route between Cais do Sodré and Alcântara.
const avenue = routes
  .find(({ name }) => name === "river")
  .points.filter(({ x }) => x < -900 && x > -3300);
assert.ok(avenue.length > 20, "Avenida 24 de Julho segment not found");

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
    await page.goto(
      `${origin}/?world=lisbon&qa=1&traffic=0&hour=15&gfx=${gfx}${noFade ? "&lodFade=0" : ""}`,
    );
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.state === "ready",
      null,
      { timeout: 180000 },
    );
    await page.addStyleTag({
      content: "#game>:not(canvas),body>:not(#game){display:none!important}",
    });
    const [a, b] = avenue;
    await page.evaluate(
      ([x, z, heading]) => window.__lisboaQA.teleport(x, z, heading, true),
      [a.x, a.z, Math.atan2(a.x - b.x, a.z - b.z)],
    );
    await page.waitForTimeout(3000);
    const run = await page.evaluate(
      async ({ points, speed }) => {
        const qa = window.__lisboaQA;
        qa.autopilot(points, speed);
        // Reach cruising speed before measuring.
        const begin = performance.now();
        while (Math.abs(qa.car?.speed ?? 0) < speed * 0.9 && performance.now() - begin < 20000)
          await new Promise((resolve) => setTimeout(resolve, 100));
        const startIndex = qa.autopilotIndex;
        qa.traceTiles(true);
        while (qa.autopilotIndex >= 0 && qa.autopilotIndex < points.length - 3)
          await new Promise((resolve) => setTimeout(resolve, 200));
        const trace = qa.traceTiles(false);
        const car = qa.car;
        qa.autopilot(null);
        return { trace, startIndex, car };
      },
      { points: avenue, speed: SPEED },
    );
    const { trace } = run;
    const band = popEvents(trace);
    const gated = gatedPopEvents(trace);
    const all = popEvents(trace, { region: "all" });
    const seconds = trace.steps.reduce((sum, step) => sum + step, 0);
    const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim();
    const dirty = execFileSync("git", ["status", "--porcelain"]).toString().trim().length > 0;
    const report = {
      tool: "tools/visual/lod-pop.mjs",
      commit,
      worktreeClean: !dirty,
      browser: `Chromium ${browser.version()} (ANGLE Metal)`,
      hardware: `${cpus()[0]?.model ?? "unknown"} × ${cpus().length}`,
      viewport: "1280x720",
      gfx,
      speedKmh: 80,
      buffer: [trace.width, trace.height],
      tile: trace.tile,
      frames: trace.frames.length,
      seconds: +seconds.toFixed(2),
      threshold: 0.08,
      crossFade: !noFade,
      lodSwitches: lodSwitchCounts(trace),
      gatedEvents: gated.length,
      gatedByKind: lodSwitchCounts({ lod: gated.map((event) => [event.frame, event.kind]) }),
      gatedWorst: gated.slice(0, 10),
      bandEvents: band.length,
      bandWorst: band.slice(0, 10),
      allTileEvents: all.length,
      allWorst: all.slice(0, 10),
      errors,
    };
    await writeFile(join(output, `${label}.json`), JSON.stringify(report, null, 2) + "\n");
    if (keepTrace) await writeFile(join(output, `${label}-trace.json`), JSON.stringify(trace));
    console.log(
      JSON.stringify({ ...report, bandWorst: band.slice(0, 3), allWorst: all.slice(0, 3) }),
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
