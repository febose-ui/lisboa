#!/usr/bin/env node
// Depth-of-field evidence for R12.4: one fixed photo-mode frame with the
// aperture closed, half open and fully open, plus the gameplay "distant blur"
// option on a skyline view. Needs a running build (LISBOA_ORIGIN or
// LISBOA_HOST/LISBOA_PORT).
//   LISBOA_PORT=5291 node tools/visual/dof-check.mjs .cache/dof-check
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";

const output = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".cache/dof-check";
const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
const hide = "#game > :not(canvas[aria-label='Lisbon in 3D']), .lisboa-ui { opacity:0 !important }";

async function open(browser, settings) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  if (settings)
    await page.addInitScript(
      (value) => localStorage.setItem("lisboa:settings", JSON.stringify(value)),
      settings,
    );
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=high&daySeconds=86400&traffic=0`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 240_000 },
  );
  return { page, errors, canvas: page.locator("#game canvas[aria-label='Lisbon in 3D']") };
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ args: gpuArgs });
try {
  const photo = await open(browser);
  await photo.page.evaluate(async () => {
    const qa = window.__lisboaQA;
    qa.setHour(15);
    qa.setWeather("clear");
    await qa.teleport(-8, 33, 0.135, true);
  });
  await photo.page.waitForTimeout(3000);
  await photo.page.evaluate(() => {
    const qa = window.__lisboaQA;
    qa.photo.enter();
    qa.photo.view([-4.6, 1.45, 37.2], [-8.3, 0.85, 33]);
    qa.photo.setInterfaceVisible(false);
  });
  for (const aperture of [0, 0.5, 1]) {
    await photo.page.evaluate(
      (value) => window.__lisboaQA.photo.setDepthOfField({ focus: 6, aperture: value }),
      aperture,
    );
    await photo.page.waitForTimeout(1500);
    await photo.canvas.screenshot({
      path: join(output, `photo-aperture-${aperture}.png`),
      style: hide,
    });
  }
  console.log(`photo: 3 shots${photo.errors.length ? `, errors ${photo.errors.join("; ")}` : ""}`);
  await photo.page.close();

  for (const distantBlur of [false, true]) {
    const play = await open(browser, { distantBlur });
    await play.page.evaluate(async () => {
      const qa = window.__lisboaQA;
      qa.freeze(true);
      qa.setHour(15);
      qa.setWeather("clear");
      await qa.teleport(-11, 34, 0.135, false);
      await qa.view([38, 8.5, 108], [-10, 4.2, 5]);
    });
    await play.page.waitForTimeout(4000);
    await play.canvas.screenshot({
      path: join(output, `distant-blur-${distantBlur ? "on" : "off"}.png`),
      style: hide,
    });
    console.log(`distant blur ${distantBlur}: ${play.errors.length} errors`);
    await play.page.close();
  }
} finally {
  await browser.close();
}
