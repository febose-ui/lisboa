import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };
const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/low-tide";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const errors = [];
const completed = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(20000);
// A reload mid-crossing would discard the live passenger. Keep Vite's HMR
// channel out of this long-running tab only while editing in parallel.
if (process.env.LISBOA_NO_HMR) await page.routeWebSocket("ws://127.0.0.1:5173/**", () => {});
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
const shot = async (name) => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(output, name + ".jpg"), quality: 90 });
};
const mission = () => page.evaluate(() => window.__lisboaQA.mission);
const board = page.locator(".chapter-board");
const ready = () =>
  page.waitForFunction(
    () => window.__lisboaQA?.mission && document.querySelector("#game").dataset.state === "ready",
    null,
    { timeout: 90000 },
  );
async function open() {
  await page.keyboard.press("Escape");
  await page.locator('[data-action="missions"]').click();
  await board.waitFor();
}
async function start(id, choice) {
  if (!(await board.isVisible())) await open();
  if (!(await board.locator('[data-brief="' + id + '"]').isVisible()))
    await board.locator(".chapter-series button").first().click();
  await board.locator('[data-brief="' + id + '"]').click();
  if (choice !== undefined) {
    await page.locator(".chapter-choices button").nth(choice).click();
    await shot(id);
  }
  await page.locator("#mission-start").click();
  await page.waitForFunction(
    (id) =>
      window.__lisboaQA.mission.missionId === id &&
      window.__lisboaQA.mission.mission.status === "active",
    id,
  );
}
async function finish(id) {
  await page.waitForFunction(
    (id) =>
      window.__lisboaQA.mission.missionId === id &&
      window.__lisboaQA.mission.mission.status === "completed",
    id,
  );
  const { moneyEur } = await mission();
  completed.push({ id, moneyEur });
  console.log(id, moneyEur);
}
const stage = (i) => page.waitForFunction((i) => window.__lisboaQA.mission.objectiveIndex === i, i);
async function onFoot() {
  const mode = await page.locator("#game").getAttribute("data-mode");
  if (mode === "vehicle") await page.keyboard.press("KeyE", { delay: 95 });
  if (mode === "transit") await page.keyboard.press("KeyF", { delay: 95 });
  await page.waitForFunction(() => document.querySelector("#game").dataset.mode === "on-foot");
}
async function travel(drive = false) {
  if (!drive) await onFoot();
  await page.evaluate(async (drive) => {
    const qa = window.__lisboaQA;
    const { x, z } = qa.mission.objective.position;
    await qa.teleport(x, z, 0, drive);
  }, drive);
}
async function boardLine(line, at, destination) {
  await onFoot();
  const berth = await page.evaluate(
    ([line, at, destination]) => window.__lisboaQA.advanceTransit(line, at, destination),
    [line, at, destination],
  );
  assert.ok(berth);
  for (const side of line === "tram-28e" ? [6.3, -6.3, 3.6, -3.6, 8.5, -8.5] : [75, 0]) {
    await page.evaluate(
      ({ berth: { position, heading }, side, line }) => {
        const x = position.x + Math.cos(heading) * side,
          z = position.z - Math.sin(heading) * side;
        return line === "ferry-cacilhas" && side === 0
          ? window.__lisboaQA.teleport(-801, 269, 0)
          : window.__lisboaQA.teleport(x, z, heading);
      },
      { berth, side, line },
    );
    await page.keyboard.press("KeyF", { delay: 100 });
    if ((await page.locator("#game").getAttribute("data-mode")) === "transit") return;
  }
  assert.fail("Missed the service at " + at);
}
const arrive = (line, stop) =>
  page.evaluate(([line, stop]) => window.__lisboaQA.advanceTransit(line, stop), [line, stop]);
async function reload() {
  await open();
  await page.locator("#mission-save").click();
  await page.reload();
  await ready();
  await open();
  await page.locator("#mission-load").click();
  await board.waitFor({ state: "hidden" });
}
try {
  await page.goto(origin + "/?world=lisbon&gfx=balanced");
  await ready();
  await page.evaluate(() => window.__lisboaQA.teleport(-8, -33, 0));
  await page.locator(".chapter-prompt").waitFor();
  await shot("street-job");
  await page.evaluate(() => window.__lisboaQA.teleport(-17, 30, 0.4));
  await page.locator(".chapter-prompt").waitFor();
  await shot("board-street");
  await page.keyboard.press("KeyJ");
  await board.waitFor();
  await board.locator(".chapter-series button").first().click();
  await shot("board");
  await board.locator('[data-brief="blue-ticket"]').click();
  assert.ok(await page.locator("#mission-start").isDisabled());
  await start("carbon-copy");
  await page.locator('.chapter-banner[data-kind="intro"]').waitFor();
  await shot("intro");
  await travel();
  await stage(1);
  await travel();
  await page.waitForTimeout(450);
  await page.keyboard.press("KeyC", { delay: 85 });
  await finish("carbon-copy");
  await shot("reward");
  await start("ink-or-ash", 1);
  await travel(true);
  await stage(1);
  assert.ok((await mission()).objective.position.x < -5000);
  await reload();
  await stage(1);
  assert.ok((await mission()).objective.position.x < -5000);
  await travel();
  await finish("ink-or-ash");
  await start("blue-ticket");
  await boardLine("tram-28e", "graca", "prazeres");
  await stage(1);
  await arrive("tram-28e", "portas-do-sol");
  await stage(2);
  await shot("tram");
  await arrive("tram-28e", "se");
  await onFoot();
  await finish("blue-ticket");
  await start("behind-the-shutters", 1);
  await travel();
  await stage(1);
  await travel();
  await finish("behind-the-shutters");
  await start("parallel-wake");
  await travel();
  await stage(1);
  await boardLine("ferry-cacilhas", "cais-do-sodre", "cacilhas");
  await stage(2);
  console.log("Boarded at Cais do Sodré. Waiting for the launch.");
  await page.waitForFunction(() => window.__lisboaQA.transit.ride?.z > 604, null, {
    timeout: 150000,
  });
  await shot("ferry");
  await page.keyboard.press("KeyC", { delay: 85 });
  await stage(3);
  await arrive("ferry-cacilhas", "cacilhas");
  await onFoot();
  await finish("parallel-wake");
  await start("morning-edition");
  await travel();
  await stage(1);
  assert.ok((await mission()).objective.position.x < -2000);
  await travel(true);
  await stage(2);
  assert.ok((await mission()).objective.position.x < -5000);
  await travel();
  await finish("morning-edition");
  await shot("ending");
  const total = (await mission()).moneyEur;
  assert.equal(total, 1050);
  await reload();
  assert.equal((await mission()).completedMissionIds.length, 6);
  await open();
  await board.locator('[data-brief="carbon-copy"]').click();
  await shot("replay");
  await start("carbon-copy");
  if ((await mission()).objectiveIndex === 0) await travel();
  await stage(1);
  await travel();
  await page.waitForTimeout(400);
  await page.keyboard.press("KeyC", { delay: 80 });
  await finish("carbon-copy");
  assert.equal((await mission()).moneyEur, total);
  const saved = await mission();
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("lisboa:settings") ?? "{}");
    localStorage.setItem("lisboa:settings", JSON.stringify({ ...settings, language: "pt-PT" }));
  });
  await reload();
  await open();
  await board.locator(".chapter-series button").first().click();
  assert.equal(await board.locator("header strong").textContent(), "Quadro de Lisboa");
  await shot("board-pt");
  await start("carbon-copy");
  await page.locator('.chapter-banner[data-kind="intro"]').waitFor();
  assert.equal(await page.locator(".chapter-banner strong").textContent(), "Papel químico");
  await shot("intro-pt");
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "results.json"),
    JSON.stringify({ completed, saved, errors }, null, 2) + "\n",
  );
} catch (error) {
  console.error(error, errors, await mission().catch(() => null));
  await shot("failure");
  throw error;
} finally {
  await browser.close();
}
