import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { localGame } from "./local-game.mjs";
const output = process.argv[2] ?? ".cache/play/drive-fleet";
await mkdir(output, { recursive: true });
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
    const errors = [],
      results = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    for (const model of [
      "hatchback",
      "sedan",
      "taxi",
      "police",
      "motorbike",
      "tuktuk",
      "van",
      "bus",
    ]) {
      await page.goto(
        origin + "/?world=lisbon&qa=1&traffic=0&hour=15&gfx=balanced&vehicle=" + model,
      );
      await page.waitForFunction(() => window.__lisboaQA?.car, null, { timeout: 90000 });
      await page.evaluate(() => window.__lisboaQA.teleport(-60, -250, 0, true));
      await page.waitForTimeout(1400);
      const start = await page.evaluate(() => window.__lisboaQA.car);
      assert.equal(start.type, model === "sedan" ? "hatchback" : model);
      assert.equal(start.sedan, model === "sedan");
      await page.keyboard.down("KeyW");
      await page.waitForTimeout(2300);
      const end = await page.evaluate(() => ({
        ...window.__lisboaQA.car,
        recoveries: window.__lisboaQA.recoveries,
      }));
      await page
        .locator("#game canvas")
        .first()
        .screenshot({ path: join(output, model + ".jpg"), quality: 84 });
      await page.keyboard.up("KeyW");
      const distance = Math.hypot(end.x - start.x, end.z - start.z);
      results.push({ model, distance, ...end });
      console.log(model, distance, end.contacts, end.speed, end.recoveries);
      assert(distance > 2 && end.contacts > 0 && end.recoveries === 0);
    }
    await writeFile(
      join(output, "driving.json"),
      JSON.stringify({ results, errors }, null, 2) + "\n",
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
