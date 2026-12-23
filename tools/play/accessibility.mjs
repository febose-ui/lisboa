/** Check accessible settings and actual remapped movement in both languages.
 * Uses a standard gamepad snapshot because headless Chromium has no USB pad. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";
const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const output = process.argv[2] ?? ".cache/play/accessibility";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.routeWebSocket("**/*", () => {});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
await page.addInitScript(() => {
  const pad = {
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  Object.defineProperty(navigator, "getGamepads", { value: () => [pad] });
  window.setButton = (id, pressed) => {
    pad.buttons[id] = { pressed, value: Number(pressed) };
  };
});
const button = async (id, pressed) =>
  page.evaluate(([id, pressed]) => window.setButton(id, pressed), [id, pressed]);
const shot = async (name) => page.screenshot({ path: join(output, name + ".jpg"), quality: 87 });
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem("lisboa:settings")));
const screen = (name) => page.locator(`#game[data-screen="${name}"]`).waitFor({ timeout: 90000 });
const tab = (key) => page.locator(`[data-tab="${key}"]`).click();
const option = (name) => page.locator(`.game-menu [name="${name}"]`);
const range = async (name, value) =>
  option(name).evaluate((el, n) => {
    el.value = String(n);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
const open = async () => {
  await screen("title");
  await page.locator('[data-view="title"] [data-action="settings"]').click();
  await screen("settings");
};
const position = async () => page.evaluate(() => window.__lisboaQA.player.position);
try {
  await page.goto(origin + "/");
  await open();
  await shot("general");
  await tab("accessibility");
  await option("accessibleMarkers").check();
  await option("reducedMotion").check();
  await tab("camera");
  await option("cameraShake").uncheck();
  await tab("display");
  await range("textScale", 1.25);
  await tab("accessibility");
  await shot("accessibility");
  await tab("mixer");
  await range("radioVolume", 0.48);
  await range("dispatchVolume", 0.8);
  await shot("mixer");
  await tab("bindingTitle");
  await page.locator('[data-key="KeyW"]').click();
  await page.keyboard.press("KeyI");
  await page.locator('[data-key="KeyP"]').click();
  await page.keyboard.press("KeyO");
  await page.locator('[data-key="Escape"]').click();
  await page.keyboard.press("KeyK");
  await page.locator('[data-pad="Escape"]').click();
  await page.waitForTimeout(300);
  await button(10, true);
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("lisboa:settings")).bindings.gamepad.Escape === 10,
  );
  await button(10, false);
  await page.locator('[data-pad="KeyW"]').click();
  await page.waitForTimeout(300);
  await button(4, true);
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("lisboa:settings")).bindings.gamepad.KeyW === 4,
  );
  await button(4, false);
  await shot("bindings");
  const prefs = await state();
  assert.equal(prefs.bindings.keyboard.KeyW, "KeyI");
  assert.equal(prefs.bindings.gamepad.KeyQ, 7);
  assert.equal(prefs.radioVolume, 0.48);
  assert.equal(prefs.dispatchVolume, 0.8);
  assert.equal(prefs.cameraShake, false);
  await tab("language");
  await option("language").selectOption("pt-PT");
  for (const [value, caption] of Object.entries({
    auto: "Automático",
    clear: "Limpo",
    cloudy: "Nublado",
    rain: "Chuva",
    fog: "Nevoeiro",
    haze: "Bruma",
    storm: "Tempestade",
  })) {
    assert.equal(
      await page.locator(`#weather-mode option[value="${value}"]`).textContent(),
      caption,
    );
  }
  await shot("language-pt");
  await page.reload();
  await open();
  assert.deepEqual((await state()).bindings, prefs.bindings);
  assert.equal(await option("language").inputValue(), "pt-PT");
  await tab("display");
  assert.equal(await option("textScale").inputValue(), "1.25");
  await tab("accessibility");
  assert.equal(await option("accessibleMarkers").isChecked(), true);
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
    "20px",
  );
  await shot("accessibility-pt");
  await tab("bindingTitle");
  await shot("bindings-pt");
  await page.keyboard.press("Escape");
  await screen("title");
  await page.keyboard.press("Enter");
  await screen("play");
  await page.locator('.game-onboarding[data-lesson="walk"]').waitFor();
  assert.match(await page.locator(".game-onboarding p").innerText(), /I A S D/);
  const a = await position();
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  assert.ok(
    Math.abs((await position()).z - a.z) < 0.15,
    "Old forward key should not move the player",
  );
  await page.keyboard.down("KeyI");
  await page.waitForFunction((z) => window.__lisboaQA.player.position.z < z - 3, a.z);
  await page.keyboard.up("KeyI");
  await page.waitForTimeout(400);
  const b = await position();
  await button(4, true);
  await page.waitForFunction((z) => window.__lisboaQA.player.position.z < z - 3, b.z);
  await button(4, false);
  const c = await position();
  await shot("hud-pt");
  await page.keyboard.press("KeyK");
  await screen("pause");
  await page.keyboard.press("KeyK");
  await screen("play");
  for (const target of ["pause", "play"]) {
    await button(10, true);
    await screen(target);
    await page.waitForTimeout(200);
    assert.equal(await page.locator("#game").getAttribute("data-screen"), target);
    await button(10, false);
    await page.waitForTimeout(100);
  }
  await page.keyboard.press("KeyO");
  await page.locator(".lisboa-modal:not([hidden]) .lisboa-phone").waitFor({ timeout: 60000 });
  await page.keyboard.press("KeyK");
  await page.locator(".lisboa-modal:not([hidden]) .lisboa-phone").waitFor({ state: "hidden" });
  await page.keyboard.press("KeyK");
  await screen("pause");
  await page.locator('[data-view="pause"] [data-action="settings"]').click();
  await tab("bindingTitle");
  await page.locator('[data-action="reset-bindings"]').click();
  assert.equal((await state()).bindings.keyboard.KeyW, "KeyW");
  assert.equal((await state()).bindings.gamepad.KeyW, 7);
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "accessibility.json"),
    JSON.stringify({ positions: [a, b, c], prefs, errors }, null, 2) + "\n",
  );
  console.log(
    "PASS EN/PT settings, persistence, real keyboard and virtual pad movement, rebound phone and pause, reset",
    a.z,
    b.z,
    c.z,
  );
} catch (error) {
  console.error(errors);
  await shot("failed").catch(() => {});
  throw error;
} finally {
  await browser.close();
}
