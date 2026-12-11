import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/g9";
const args =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    Object.defineProperty(navigator, "getGamepads", { value: () => [pad] });
    window.__controller = pad;
  });
  let first = true;
  await page.route("**/lisbon/manifest.json", async (route) => {
    if (first) {
      first = false;
      await delay(1100);
    }
    await route.continue();
  });
  const game = page.locator("#game");
  const modal = page.locator(".game-menu");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const screen = (value) =>
    page.waitForFunction(
      (value) => document.querySelector("#game").dataset.screen === value,
      value,
    );
  const screenshot = (name) => game.screenshot({ path: join(output, `${name}.png`) });
  const controller = async (index) => {
    await page.evaluate((index) => {
      window.__controller.buttons[index] = { pressed: true, value: 1 };
    }, index);
    await page.waitForTimeout(140);
    await page.evaluate((index) => {
      window.__controller.buttons[index] = { pressed: false, value: 0 };
    }, index);
    await page.waitForTimeout(100);
  };

  await page.goto(origin);
  await page.locator("#loading-shell").waitFor();
  await page.waitForFunction(() => Number(document.querySelector("#loading-progress").value) > 0);
  await screenshot("loading");
  await screen("title");
  await button("New game").waitFor();
  await screenshot("title");
  const pausedFrame = await game.getAttribute("data-frame");
  await page.waitForTimeout(250);
  assert.equal(await game.getAttribute("data-frame"), pausedFrame);
  await controller(0);
  await screen("play");
  await page.locator(".drive-radar canvas").waitFor();

  const start = await game.getAttribute("data-position");
  await page.evaluate(() => {
    window.__controller.axes[1] = -0.85;
  });
  await page.waitForFunction(
    (position) => document.querySelector("#game").dataset.position !== position,
    start,
  );
  await page.evaluate(() => {
    window.__controller.axes[1] = 0;
  });

  await page.keyboard.press("Escape");
  await screen("pause");
  await screenshot("pause");
  await controller(13);
  await controller(0);
  await screen("missions");
  await modal.locator("#mission-list").waitFor();
  await controller(1);
  await screen("pause");
  await controller(13);
  await controller(13);
  await controller(0);
  await screen("settings");
  await screenshot("settings");
  await modal.getByLabel("Language", { exact: true }).selectOption("pt-PT");
  await modal.getByLabel("Gráficos", { exact: true }).selectOption("fast");
  await modal.getByLabel("Inverter eixo vertical", { exact: true }).check();
  const setSlider = (name, value) =>
    modal.getByRole("slider", { name, exact: true }).evaluate((field, value) => {
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  await setSlider("Volume", "0.35");
  await setSlider("Sensibilidade da câmara", "1.45");
  const preferences = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("lisboa:settings")),
  );
  assert.equal(preferences.language, "pt-PT");
  assert.equal(preferences.invertY, true);
  assert.equal(preferences.volume, 0.35);
  assert.equal(preferences.sensitivity, 1.45);
  await screenshot("settings-pt");
  await controller(1);
  await screen("pause");
  await controller(9);
  await screen("play");

  await controller(3);
  await page.locator(".lisboa-live-map[data-map='open']").waitFor({ timeout: 45_000 });
  await page.waitForFunction(
    () => document.querySelector("#game").dataset.waypoint?.length > 0,
    null,
    { timeout: 30_000 },
  );
  await screenshot("map");
  await page.keyboard.press("Escape");
  await page.locator(".lisboa-live-map[data-map='open']").waitFor({ state: "hidden" });
  await page.locator(".drive-radar canvas").waitFor();
  await screenshot("hud");

  // Test persistence on a fresh city boot and bring the default English back.
  await page.reload();
  await screen("title");
  await button("Novo jogo").waitFor();
  await button("Definições").click();
  assert.equal(await modal.getByLabel("Gráficos", { exact: true }).inputValue(), "fast");
  assert.equal(await modal.getByLabel("Inverter eixo vertical", { exact: true }).isChecked(), true);
  await modal.getByLabel("Idioma", { exact: true }).selectOption("en");
  await button("Back").click();
  await button("New game").click();
  await screen("play");
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "hud-check.json"),
    JSON.stringify({ preferences, errors }, null, 2) + "\n",
  );
  console.log(
    `Title, loading, HUD, full map, settings and controller verified. Captures in ${output}.`,
  );
} finally {
  await browser.close();
}
