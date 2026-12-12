import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";

const output = process.argv[2] ?? ".cache/play/ferry";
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
      JSON.stringify({ start, departed, arrival, landed, errors }, null, 2) + "\n",
    );
    console.log("Boarded at Cais do Sodré, sailed and landed in Cacilhas");
  } finally {
    await browser.close();
  }
});
