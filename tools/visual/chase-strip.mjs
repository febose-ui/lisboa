#!/usr/bin/env node
// Live 80 km/h chase strip for the TAA ghosting check (R12.1).
//   LISBOA_PORT=5293 node tools/visual/chase-strip.mjs docs/screenshots/rev/R12/chase --aa=smaa,taa
// Drives the mapped Baixa to Belém route with the chase camera, unfrozen, and
// takes the same numbered shots for each anti-aliasing mode at the same
// distances along the route. Uses the dev server because the route planner
// imports source modules. Montage the result with tools/visual/montage.mjs.
// A mode suffixed "-noblur" (for example taa-noblur) saves the motion blur
// setting off before the game loads, for the R12.5 on/off comparison.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "../play/local-game.mjs";
import { planCoastalDrive } from "../play/coastal-route.mjs";

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const flag = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const output = positional[0] ?? ".cache/chase-strip";
const modes = flag("aa", "smaa,taa").split(",").filter(Boolean);
const preset = flag("preset", "high");
const speed = 80 / 3.6;
const marks = [40, 60, 80, 100, 120, 140];

const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];

await mkdir(output, { recursive: true });
await localGame(
  async (origin) => {
    const browser = await chromium.launch({ args: gpuArgs });
    try {
      for (const mode of modes) {
        const [aa, variant] = mode.split("-");
        const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
        if (variant === "noblur")
          await page.addInitScript(() =>
            localStorage.setItem("lisboa:settings", JSON.stringify({ motionBlur: false })),
          );
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.goto(
          `${origin}/?world=lisbon&qa=1&gfx=${preset}&aa=${aa}&daySeconds=86400&traffic=0`,
        );
        await page.waitForFunction(
          () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
          null,
          { timeout: 240_000 },
        );
        const { points, offset, entry } = await planCoastalDrive(page);
        const path = points.map(({ x, z }) => ({ x, z }));
        await page.evaluate(
          async ({ entry }) => {
            const qa = window.__lisboaQA;
            qa.setHour(15);
            qa.setWeather("clear");
            await qa.teleport(entry.x, entry.z, entry.heading, true);
          },
          { entry },
        );
        await page.waitForTimeout(3000);
        await page.evaluate(
          ({ path, speed, offset }) => window.__lisboaQA.autopilot(path, speed, offset),
          {
            path,
            speed,
            offset,
          },
        );
        const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
        for (const [index, mark] of marks.entries()) {
          await page.waitForFunction((target) => window.__lisboaQA.autopilotIndex >= target, mark, {
            timeout: 60_000,
            polling: 16,
          });
          await canvas.screenshot({
            path: join(output, `${String(index).padStart(2, "0")}-${mode}.png`),
            style:
              "#game > :not(canvas[aria-label='Lisbon in 3D']), .lisboa-ui, .drive-hud { opacity:0 !important }",
          });
        }
        const car = await page.evaluate(() => window.__lisboaQA.car);
        console.log(`${mode}: ${marks.length} shots, speed ${(car.speed * 3.6).toFixed(1)} km/h`);
        if (errors.length) console.log(`${mode} errors: ${errors.join("; ")}`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  { dev: true },
);
