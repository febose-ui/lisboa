// Fixed profile camera. Exercise real controls and photograph the passing player
// at two world-space gates, independent of elapsed time and browser speed.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";

const output = process.argv[2] ?? ".cache/play/stride";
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
    await page.goto(origin + "/?world=lisbon&qa=1&gfx=cinematic&hour=15");
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.state === "ready",
      null,
      { timeout: 120000 },
    );
    await page.addStyleTag({
      content: "#game>:not(canvas),body>:not(#game){display:none!important}",
    });
    for (const clip of ["walk", "run"]) {
      await page.evaluate(async () => {
        const qa = window.__lisboaQA;
        await qa.teleport(-16, 36, 0);
        const y = qa.height(-16, 30);
        await qa.view([-20.7, y + 1.12, 30], [-16, y + 0.97, 30]);
      });
      await page.waitForTimeout(1400);
      if (clip === "run") await page.keyboard.down("ShiftLeft");
      await page.keyboard.down("KeyW");
      try {
        for (const z of [31.7, 30.1]) {
          await page.waitForFunction((z) => window.__lisboaQA.player.position.z <= z, z, {
            timeout: 8000,
          });
          const player = await page.evaluate(() => window.__lisboaQA.player);
          assert(Math.abs(player.position.x + 16) < 1, JSON.stringify(player));
          console.log(clip, z, player.position);
          await page.screenshot({ path: join(output, clip + "-" + z + ".jpg"), quality: 94 });
        }
      } finally {
        await page.keyboard.up("KeyW");
        await page.keyboard.up("ShiftLeft");
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
