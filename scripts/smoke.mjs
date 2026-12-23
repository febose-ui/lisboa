import { createServer } from "vite";
import { chromium } from "@playwright/test";

const existingOrigin = process.env.LISBOA_SMOKE_ORIGIN;
const bica = process.argv.includes("--bica");
const lisbon = bica || process.argv.includes("--lisbon");
const streamed = lisbon || process.argv.includes("--streamed");
// Use only the server we started. A different checkout may already own the
// usual preview port, so racing a child process against a fetch is unsafe.
const server = existingOrigin
  ? undefined
  : await createServer({
      cacheDir: "node_modules/.vite-smoke",
      server: { host: "127.0.0.1", port: 0, open: false },
    });
let browser;
try {
  await server?.listen();
  const origin = existingOrigin ?? server?.resolvedUrls?.local[0]?.replace(/\/$/, "");
  if (!origin) throw new Error("Missing Vite URL");
  const metal = process.platform === "darwin" && !process.argv.includes("--software");
  browser = await chromium.launch({
    args: metal ? ["--use-angle=metal"] : ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: bica ? { width: 800, height: 450 } : { width: 1280, height: 720 },
  });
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
    streamed ? `${origin}/?world=${world}${bica ? "&spot=bica" : ""}` : `${origin}/?world=fixture`,
  );
  const game = page.locator("#game[data-state=ready]");
  await game.waitFor({ timeout: 60_000 }).catch((error) => {
    if (errors.length) throw new Error(errors.join("\n"), { cause: error });
    throw error;
  });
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
    await page.waitForFunction(() => {
      const state = document.querySelector("#game")?.dataset;
      return Number(state?.pedestrians) > 0 && Number(state?.pitchedRoofs) > 0;
    });
    if (!bica) {
      await page.waitForFunction(() => {
        const state = document.querySelector("#game")?.dataset;
        return state?.arch === "4.30" && Number(state.lamps) > 0;
      });
      await page.locator("#settings summary").click();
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
        .some(({ name }) => name.includes("/road-graph.json")),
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
    // Wait for the simulation to move the player instead of guessing how long
    // a frame takes on a loaded software renderer.
    const walked = await page
      .waitForFunction(
        (before) => {
          const position = document.querySelector("#game")?.dataset.position;
          return position !== undefined && position !== before && position;
        },
        start,
        { timeout: 15_000 },
      )
      .then((handle) => handle.jsonValue())
      .catch(() => null);
    await page.keyboard.up("KeyW");
    if (!walked) throw new Error("Walking did not move the player.");

    await page.keyboard.press("KeyE");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "vehicle");
    // The exit key publishes the walker position, so wait for the driving
    // readout to report the parked car before holding the throttle.
    const parked = await page
      .waitForFunction(
        (walker) => {
          const position = document.querySelector("#game")?.dataset.position;
          return position !== undefined && position !== walker && position;
        },
        walked,
        { timeout: 15_000 },
      )
      .then((handle) => handle.jsonValue())
      .catch(() => null);
    if (!parked) throw new Error("Driving did not move the car.");
    await page.keyboard.down("KeyW");
    const moved = await page
      .waitForFunction(
        ({ parkedAt, walkedAt, requireSpeed }) => {
          const state = document.querySelector("#game")?.dataset;
          if (!state) return false;
          const changed = state.position !== parkedAt && state.position !== walkedAt;
          if (!changed) return false;
          return requireSpeed ? Number(state.vehicleSpeed) > 0.5 : true;
        },
        { parkedAt: parked, walkedAt: walked, requireSpeed: lisbon },
        { timeout: 20_000 },
      )
      .then(() => true)
      .catch(() => false);
    await page.keyboard.up("KeyW");
    if (!moved)
      throw new Error(
        lisbon ? "The Rapier car did not accelerate." : "Driving did not move the car.",
      );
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
  await page.evaluate(() => {
    window.__smokeStartedAt = performance.now();
  });
  // Assert both a 30 s live window and steady frames, waiting long enough for a
  // loaded software renderer to finish 30 frames instead of failing early.
  const loopRan = await page
    .waitForFunction(
      (frame) => {
        const state = document.querySelector("#game")?.dataset;
        return (
          state !== undefined &&
          Number(state.frame) - frame >= 30 &&
          performance.now() - (window.__smokeStartedAt ?? performance.now()) >= 30_000
        );
      },
      firstFrame,
      { timeout: 120_000 },
    )
    .then(() => true)
    .catch(() => false);
  const lastFrame = Number(await game.getAttribute("data-frame"));
  if (!loopRan || lastFrame - firstFrame < 30)
    throw new Error("The render loop stopped during the smoke test.");
  if (bica) {
    await page.waitForFunction(
      () => {
        const state = document.querySelector("#game")?.dataset;
        return state?.bicaDoors === "open" && Number(state.bicaDistance) > 200;
      },
      undefined,
      { timeout: 300_000 },
    );
    await page.keyboard.press("KeyF");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "on-foot");
  }
  if (lisbon && !bica) {
    const missions = page.locator("#mission-panel");
    await missions.getByText("Missions", { exact: true }).click();
    const mission = missions.getByLabel("Mission", { exact: true });
    // Starting a mission closes the panel to show the objective.
    const reopen = () => missions.getByText("Missions", { exact: true }).click();
    if ((await mission.locator("option").count()) !== 5)
      throw new Error("Mission list is incomplete.");
    await mission.selectOption("taxi-cais-chiado");
    await missions.getByRole("button", { name: "Start" }).click();
    await page.waitForFunction(
      () => document.querySelector("#mission-panel")?.dataset.missionId === "taxi-cais-chiado",
    );
    await reopen();
    await missions.getByRole("button", { name: "Save" }).click();
    await missions.getByText("Mission saved", { exact: false }).waitFor();
    await missions.getByRole("button", { name: "Abandon" }).click();
    await mission.selectOption("delivery-alfragide-baixa");
    await missions.getByRole("button", { name: "Start" }).click();
    await page.waitForFunction(
      () =>
        document.querySelector("#mission-panel")?.dataset.missionId === "delivery-alfragide-baixa",
    );
    await reopen();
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
    const readyAfter = () =>
      page.waitForFunction(
        () => {
          const state = document.querySelector("#game")?.dataset;
          return state?.state === "ready" && Number(state.frame) >= 5;
        },
        undefined,
        { timeout: 90_000 },
      );
    await page.goto(`${origin}/?world=lisbon&spot=belem`);
    await readyAfter();
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.belem === "1.20",
      undefined,
      { timeout: 60_000 },
    );
    await page.goto(`${origin}/?world=lisbon&spot=monsanto`);
    await readyAfter();
    await page.waitForFunction(
      () => {
        const state = document.querySelector("#game")?.dataset;
        return (
          Number(state?.trees) > 100 && Number(state?.playerY) > 40 && Number(state?.playerY) < 240
        );
      },
      undefined,
      { timeout: 60_000 },
    );
    await page.goto(`${origin}/?world=lisbon&spot=arch`);
    await readyAfter();
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.arch === "4.30",
      undefined,
      { timeout: 60_000 },
    );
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
    await server?.close();
  }
}
