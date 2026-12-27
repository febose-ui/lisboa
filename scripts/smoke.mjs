import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";

import { previewOrigin } from "../tools/local-preview.mjs";
import { waitForLocalVite } from "../tools/vite-ready.mjs";

const existingOrigin = process.env.LISBOA_SMOKE_ORIGIN;
const origin = existingOrigin ?? previewOrigin();
const bica = process.argv.includes("--bica");
const lisbon = bica || process.argv.includes("--lisbon");
const streamed = lisbon || process.argv.includes("--streamed");
const metal = process.platform === "darwin" && process.argv.includes("--gpu");
const server = existingOrigin
  ? undefined
  : spawn("npm", ["run", "dev"], {
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "inherit"],
      shell: process.platform === "win32",
    });
const stopped = server && once(server, "exit");
let browser;

async function waitForExistingPreview() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(origin)).ok) return;
    } catch {
      // Vite is starting.
    }
    await delay(250);
  }
  throw new Error(`The requested preview did not respond at ${origin}.`);
}

try {
  if (server) await waitForLocalVite(server, origin);
  else await waitForExistingPreview();
  browser = await chromium.launch({
    args: metal
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: bica ? { width: 800, height: 450 } : { width: 1280, height: 720 },
  });
  // A shared development server may reload while a timed drive is in progress.
  if (existingOrigin) await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  page.setDefaultTimeout(30_000);
  const errors = [];
  if (lisbon && !bica)
    await page.addInitScript(() => {
      window.__smokeAnalysers = [];
      const createAnalyser = AudioContext.prototype.createAnalyser;
      AudioContext.prototype.createAnalyser = function () {
        const analyser = createAnalyser.call(this);
        window.__smokeAnalysers.push(analyser);
        return analyser;
      };
    });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const world = lisbon ? "lisbon" : "streamed";
  await page.goto(
    streamed
      ? `${origin}/?world=${world}&qa=1${bica ? "&spot=bica" : ""}`
      : `${origin}/?world=fixture`,
  );
  const game = page.locator("#game[data-state=ready]");
  await game.waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => Number(document.querySelector("#game")?.dataset.frame) >= 5);
  if (streamed && Number(await game.getAttribute("data-chunks")) < 2) {
    throw new Error("The streamed world did not load multiple chunks.");
  }
  if (lisbon) {
    if (
      (await game.getAttribute("data-world")) !== "real" ||
      Number(await game.getAttribute("data-buildings")) === 0
    ) {
      throw new Error("The real Lisbon scene is missing building data.");
    }
    await page.waitForFunction((bica) => {
      const state = document.querySelector("#game")?.dataset;
      const people = bica ? window.__lisboaQA.pedestrians.length : Number(state?.pedestrians);
      return people > 0 && Number(state?.pitchedRoofs) > 0;
    }, bica);
    if (!bica) {
      await page.waitForFunction(() => {
        const state = document.querySelector("#game")?.dataset;
        return state?.arch === "4.30" && Number(state.lamps) > 0;
      });
      await page.getByLabel("Time of day").selectOption("23");
      await page.waitForFunction(
        () => Number(document.querySelector("#game")?.dataset.lampGlow) > 0.9,
      );
      await page.getByLabel("Time of day").selectOption("15");
      if ((await page.evaluate(() => window.__smokeAnalysers.length)) !== 0)
        throw new Error("Audio started before the user enabled sound.");
      await page.getByRole("button", { name: "City view" }).click();
      await page.getByRole("button", { name: "Street view" }).click();
      await page.locator("#game canvas").click({ position: { x: 400, y: 380 } });
      await page.waitForFunction(
        () => Number(document.querySelector("#game")?.dataset.trafficMoving) > 0,
      );
      await page.keyboard.down("Space");
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.grounded === "false",
      );
      await page.keyboard.up("Space");
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.grounded === "true",
      );
    }
    const graphLoaded = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some(({ name }) => name.endsWith("/road-graph.json")),
    );
    if (graphLoaded) throw new Error("Lisbon startup downloaded the full road graph.");
  }

  if (bica) {
    await page.getByText("F board Bica", { exact: false }).waitFor();
    await page.keyboard.press("KeyF");
    await page.waitForFunction(() => {
      const state = document.querySelector("#game")?.dataset;
      return state?.mode === "transit" && Number(state.bicaDistance) > 5;
    });
  } else {
    const start = await game.getAttribute("data-position");
    await page.keyboard.down("KeyW");
    try {
      await page.waitForFunction(
        (position) => document.querySelector("#game")?.dataset.position !== position,
        start,
      );
    } finally {
      await page.keyboard.up("KeyW");
    }

    await page.keyboard.press("KeyE");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "vehicle");
    const parked = await game.getAttribute("data-position");
    await page.keyboard.down("KeyW");
    try {
      await page.waitForFunction(
        ({ position, checkSpeed }) => {
          const state = document.querySelector("#game")?.dataset;
          return state?.position !== position && (!checkSpeed || Number(state.vehicleSpeed) > 0.5);
        },
        { position: parked, checkSpeed: lisbon },
      );
    } finally {
      await page.keyboard.up("KeyW");
    }
    if (lisbon) {
      await page.keyboard.down("Space");
      await page.waitForFunction(
        () => Math.abs(Number(document.querySelector("#game")?.dataset.vehicleSpeed)) < 0.4,
      );
      await page.keyboard.up("Space");
    }
    await page.keyboard.press("KeyE");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "on-foot");
  }

  const firstFrame = Number(await game.getAttribute("data-frame"));
  await delay(30_000);
  const lastFrame = Number(await game.getAttribute("data-frame"));
  if (lastFrame - firstFrame < 30)
    throw new Error("The render loop stopped during the smoke test.");
  if (bica) {
    await page.waitForFunction(
      () => {
        const state = document.querySelector("#game")?.dataset;
        return state?.bicaDoors === "open" && Number(state.bicaDistance) > 200;
      },
      undefined,
      { timeout: 120_000 },
    );
    await page.keyboard.press("KeyF");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "on-foot");
  }
  if (lisbon && !bica) {
    const missions = page.locator("#mission-panel");
    await missions.getByText("Missions", { exact: true }).click();
    const mission = missions.getByLabel("Mission", { exact: true });
    if ((await mission.locator("optgroup[label='Story missions'] option").count()) < 8)
      throw new Error("Mission list is incomplete.");
    await mission.selectOption("taxi-cais-chiado");
    await missions.getByRole("button", { name: "Start" }).click();
    await page.waitForFunction(
      () => document.querySelector("#mission-panel")?.dataset.missionId === "taxi-cais-chiado",
    );
    await missions.getByRole("button", { name: "Save" }).click();
    await missions.getByText("Mission saved", { exact: false }).waitFor();
    await missions.getByRole("button", { name: "Abandon" }).click();
    await mission.selectOption("delivery-alfragide-baixa");
    await missions.getByRole("button", { name: "Start" }).click();
    await page.waitForFunction(
      () =>
        document.querySelector("#mission-panel")?.dataset.missionId === "delivery-alfragide-baixa",
    );
    await missions.getByRole("button", { name: "Load" }).click();
    await missions.getByText("Mission loaded", { exact: false }).waitFor();
    if ((await missions.getAttribute("data-mission-id")) !== "taxi-cais-chiado")
      throw new Error("The game did not restore the saved mission.");
    await missions.getByText("Missions", { exact: true }).click();
    await page.getByRole("button", { name: "Enable sound" }).click();
    await page.getByRole("button", { name: "Radio off" }).click();
    await page.getByText("Rádio Vaga 98.6", { exact: false }).waitFor();
    await page.waitForFunction(() => {
      const analyser = window.__smokeAnalysers[0];
      if (!analyser) return false;
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      return samples.some((sample) => Math.abs(sample) > 0.003);
    });
    await page.getByRole("button", { name: "Mute sound" }).click();
    await page.locator("#game[data-audio=paused]").waitFor();

    await page.setViewportSize({ width: 800, height: 450 });
    await page.goto(`${origin}/?world=lisbon&spot=belem`);
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.belem === "1.20");
    await page.goto(`${origin}/?world=lisbon&spot=monsanto`);
    await page.waitForFunction(() => {
      const state = document.querySelector("#game")?.dataset;
      return (
        Number(state?.trees) > 100 && Number(state?.playerY) > 40 && Number(state?.playerY) < 240
      );
    });
    await page.goto(`${origin}/?world=lisbon&spot=arch`);
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.arch === "4.30");
    await page.keyboard.down("ShiftLeft");
    await page.keyboard.down("KeyW");
    await page.waitForFunction(
      () => Number(document.querySelector("#game")?.dataset.position?.split(",")[1]) < -102,
      undefined,
      { timeout: 60_000 },
    );
    await page.keyboard.up("KeyW");
    await page.keyboard.up("ShiftLeft");
  }
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    `Smoke passed: ${bica ? "board, ride and alight at Bica" : lisbon ? "walk, jump, drive, traffic, mission save/load, sound, radio, arch passage, lamps, Belém and Monsanto" : "walk, enter, drive, exit"} and ${lastFrame - firstFrame} frames over 30 s with zero console or page errors.`,
  );
} finally {
  try {
    await browser?.close();
  } finally {
    if (server && server.exitCode === null && server.pid !== undefined) {
      process.kill(process.platform === "win32" ? server.pid : -server.pid, "SIGTERM");
      await stopped;
    }
  }
}
