// Exercise automatic fallback under sustained, repeatable main-thread pressure.
// This is a functional test. Use laptop.mjs for performance measurements.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const state = () => page.locator("#game").getAttribute("data-graphics");
  async function enter(suffix = "") {
    await page.goto(origin + "/?world=lisbon&qa=1" + suffix);
    await page.waitForFunction(
      () => Number(document.querySelector("#game").dataset.frame) > 10,
      null,
      { timeout: 90000 },
    );
  }
  await enter();
  assert.equal(await state(), "balanced", "this probe needs a hardware renderer");
  await page.evaluate(() => {
    const deadline = performance.now() + 14000;
    function work() {
      if (
        performance.now() > deadline ||
        document.querySelector("#game").dataset.graphics === "fast"
      )
        return;
      const until = performance.now() + 31;
      while (performance.now() < until) {
        /* simulated CPU work */
      }
      requestAnimationFrame(work);
    }
    requestAnimationFrame(work);
  });
  await page.waitForFunction(
    () => document.querySelector("#game").dataset.graphics === "fast",
    null,
    { timeout: 18000 },
  );
  assert.equal(await page.locator("#graphics-mode").inputValue(), "fast");
  assert.equal(await page.locator('select[name="quality"]').inputValue(), "fast");
  // A volume edit must not persist the fallback as an explicit graphics choice.
  await page.locator('input[name="volume"]').evaluate((slider) => {
    slider.value = "0.5";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("lisboa:settings")));
  assert.equal(saved.volume, 0.5);
  assert.equal(saved.quality, undefined);
  await enter();
  assert.equal(await state(), "fast", "recommendation survives a reload");
  await enter("&gfx=balanced");
  assert.equal(await state(), "balanced", "URL takes precedence");
  await page.locator("#graphics-mode").selectOption("cinematic");
  await page.waitForTimeout(1400);
  assert.equal(await page.locator('select[name="quality"]').inputValue(), "cinematic");
  await page.locator("#graphics-mode").selectOption("fast");
  await page.waitForTimeout(500);
  await page.locator("#graphics-mode").selectOption("balanced");
  await page.waitForTimeout(1200);
  await enter();
  assert.equal(await state(), "balanced", "manual choice survives a reload");
  assert.deepEqual(errors, []);
  console.log("Quality fallback, menu sync, override, post pipeline recreation and reload passed.");
} finally {
  await browser.close();
}
