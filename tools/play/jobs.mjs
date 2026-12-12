// R7 C11 playthrough: node tools/play/jobs.mjs [output-directory]
// Plays every new mission in the real Lisbon build through the Missions panel:
// the taxi and tuk-tuk fares from their ranks, the Avenida sprint, the 28E time
// trial, the miradouro photo challenge, the Alfama azulejo hunt, both deliveries,
// then the story chapters "A New Coat" (repaint at Pinturas Martim) and "Fado at
// Midnight". It saves, reloads and loads, and checks every completion and the
// wallet survive. Viewport screenshots only.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/c11";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(60_000);
  if (process.env.LISBOA_NO_HMR) await page.routeWebSocket("ws://127.0.0.1:5173/**", () => {});
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const canvas = page.locator("#game canvas").first();
  const panel = page.locator("#mission-panel");
  const mode = () => page.locator("#game").getAttribute("data-mode");
  const snapshot = () => page.evaluate(() => window.__lisboaQA.mission);
  const completed = [];
  const shot = (name) => canvas.screenshot({ path: join(output, `${name}.png`) });

  async function onFoot() {
    const current = await mode();
    if (current === "vehicle") await page.keyboard.press("KeyE", { delay: 75 });
    if (current === "transit") await page.keyboard.press("KeyF", { delay: 75 });
    if (current !== "on-foot")
      await page.waitForFunction(() => document.querySelector("#game").dataset.mode === "on-foot");
  }
  async function showMenu() {
    if ((await panel.getAttribute("open")) === null) await panel.locator("summary").click();
  }
  async function start(id) {
    await showMenu();
    await panel.getByLabel("Mission", { exact: true }).selectOption(id);
    await panel.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForFunction((id) => window.__lisboaQA.mission.missionId === id, id);
    await panel.locator("summary").click();
    await canvas.click({ position: { x: 620, y: 460 } });
  }
  async function finish(id) {
    await page.waitForFunction((id) => {
      const { missionId, mission } = window.__lisboaQA.mission;
      return missionId === id && mission.status === "completed";
    }, id);
    const { moneyEur } = await snapshot();
    completed.push({ id, moneyEur });
    console.log(`Completed ${id} · €${moneyEur}`);
  }
  async function reached(index) {
    await page.waitForFunction(
      (index) => window.__lisboaQA.mission.objectiveIndex === index,
      index,
    );
  }
  async function placeAtObjective({ drive = false } = {}) {
    if (!drive) await onFoot();
    await page.evaluate(async (drive) => {
      const qa = window.__lisboaQA;
      const { x, z } = qa.mission.objective.position;
      await qa.teleport(x, z, 0, drive);
    }, drive);
  }
  async function clearSearch() {
    await onFoot();
    await page.evaluate(() => window.__lisboaQA.teleport(-5690, -1090, 0));
    await page.waitForFunction(() => window.__lisboaQA.mission.wanted.level === 0, null, {
      timeout: 60_000,
    });
  }
  /** Walks to the rank, waits for its vehicle and gets in. */
  async function takeRank(type) {
    await onFoot();
    const anchor = await page.evaluate(() => window.__lisboaQA.mission.objective.position);
    await page.evaluate(({ x, z }) => window.__lisboaQA.teleport(x, z, 0), anchor);
    await page.waitForFunction(
      (type) => window.__lisboaQA.ranks.some((rank) => rank.type === type && !rank.driver),
      type,
    );
    const rank = await page.evaluate(
      (type) => window.__lisboaQA.ranks.find((rank) => rank.type === type),
      type,
    );
    assert.ok(await page.evaluate((id) => window.__lisboaQA.enterVehicle(id), rank.id));
    await page.waitForFunction(() => document.querySelector("#game").dataset.mode === "vehicle");
    return rank;
  }
  async function board(line, at, destination) {
    await onFoot();
    const berth = await page.evaluate(
      ([line, at, destination]) => window.__lisboaQA.advanceTransit(line, at, destination),
      [line, at, destination],
    );
    assert.ok(berth, `Service ${line} stopped at ${at}`);
    for (const side of [6.3, -6.3, 3.6, -3.6, 8.5, -8.5]) {
      await page.evaluate(
        ({ berth: { position, heading }, side }) =>
          window.__lisboaQA.teleport(
            position.x + Math.cos(heading) * side,
            position.z - Math.sin(heading) * side,
            heading,
          ),
        { berth, side },
      );
      await page.keyboard.press("KeyF", { delay: 100 });
      try {
        await page.waitForFunction(
          () => document.querySelector("#game").dataset.mode === "transit",
          null,
          { timeout: 2500 },
        );
        return;
      } catch {
        // Try the other side of the tram.
      }
    }
    assert.fail(`Could not board ${line} at ${at}`);
  }
  async function rideTo(line, stop) {
    const berth = await page.evaluate(
      ([line, stop]) => window.__lisboaQA.advanceTransit(line, stop),
      [line, stop],
    );
    assert.ok(berth, `Arrived at ${stop}`);
  }

  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=fast&hour=14`);
  await page.waitForFunction(
    () => window.__lisboaQA?.mission && window.__lisboaQA.pedestrians.length,
    null,
    { timeout: 180_000 },
  );

  // Taxi fare from the Rossio rank.
  await start("fare-rossio-cais");
  const taxi = await takeRank("taxi");
  console.log(`Taxi rank: ${taxi.id} at ${taxi.x}, ${taxi.z}`);
  await shot("c11-taxi-rank");
  // The rank is inside the pickup radius: getting in collects the passenger.
  await reached(1);
  await placeAtObjective({ drive: true });
  await finish("fare-rossio-cais");

  // Tuk-tuk tour from the Sé.
  await start("fare-tuktuk-graca");
  const tuktuk = await takeRank("tuktuk");
  console.log(`Tuk-tuk rank: ${tuktuk.id} at ${tuktuk.x}, ${tuktuk.z}`);
  await page.waitForTimeout(800);
  await shot("c11-tuktuk-rank");
  for (let stage = 1; stage < 3; stage++) {
    await reached(stage);
    await placeAtObjective({ drive: true });
  }
  await finish("fare-tuktuk-graca");
  await shot("c11-tuktuk-senhora-do-monte");

  // The Avenida sprint in whatever car is at hand.
  await start("race-avenida");
  for (let gate = 0; gate < 3; gate++) {
    await reached(gate);
    await placeAtObjective({ drive: true });
  }
  await finish("race-avenida");

  // 28E time trial.
  await start("trial-28e");
  await board("tram-28e", "graca", "prazeres");
  await reached(1);
  await rideTo("tram-28e", "portas-do-sol");
  await reached(2);
  await shot("c11-tram-trial");
  await rideTo("tram-28e", "se");
  await finish("trial-28e");
  await onFoot();

  // Miradouro photo challenge.
  await start("photo-miradouros");
  for (let photo = 0; photo < 3; photo++) {
    await reached(photo);
    await placeAtObjective();
    await page.waitForTimeout(400);
    if (photo === 1) await shot("c11-photo-senhora-do-monte");
    await page.keyboard.press("KeyC", { delay: 80 });
  }
  await finish("photo-miradouros");

  // Azulejo hunt in Alfama.
  await start("azulejo-hunt-alfama");
  for (let tile = 0; tile < 4; tile++) {
    await reached(tile);
    await placeAtObjective();
    if (tile === 2) {
      await page.waitForTimeout(500);
      await shot("c11-azulejo-hunt");
    }
  }
  await finish("azulejo-hunt-alfama");

  // Deliveries.
  await start("delivery-belem-pastries");
  await placeAtObjective();
  await reached(1);
  await placeAtObjective();
  await finish("delivery-belem-pastries");

  await start("delivery-market-bairro-alto");
  await placeAtObjective({ drive: true });
  await reached(1);
  await placeAtObjective({ drive: true });
  await finish("delivery-market-bairro-alto");

  // Story: "A New Coat" needs the repaint money the jobs earned.
  await start("a-new-coat");
  await placeAtObjective({ drive: true });
  await reached(1);
  assert.ok((await snapshot()).wanted.level > 0, "Martim Moniz raises the alert");
  await page.waitForTimeout(1500);
  const garage = await page.evaluate(() =>
    window.__lisboaQA.garages.find((candidate) => candidate.id === "oficina-mouraria"),
  );
  assert.ok(garage, "Pinturas Martim is fitted");
  const repaintsBefore = await page.evaluate(() => window.__lisboaQA.repaints);
  {
    const tx = Math.cos(garage.heading);
    const tz = -Math.sin(garage.heading);
    const { x, z } = garage.bay;
    await page.evaluate(
      ([sx, sz, h]) => window.__lisboaQA.teleport(sx, sz, h, true),
      [x + tx * 20, z + tz * 20, Math.atan2(tx, tz)],
    );
    await page.waitForTimeout(1500);
    for (let d = 20; d >= 0; d -= 4) {
      await page.evaluate(
        ([sx, sz, h]) => window.__lisboaQA.teleport(sx, sz, h, true),
        [x + tx * d, z + tz * d, Math.atan2(tx, tz)],
      );
      await page.waitForTimeout(350);
    }
  }
  await page.waitForFunction((before) => window.__lisboaQA.repaints > before, repaintsBefore, {
    timeout: 20_000,
  });
  // Since R7 C12 the repaint happens inside the garage; wait to be back on the street.
  await page.waitForFunction(() => !window.__lisboaQA.interior && !window.__lisboaQA.fading);
  await page.waitForTimeout(300);
  await shot("c11-new-coat-repainted");
  await finish("a-new-coat");

  // Story: "Fado at Midnight".
  await start("fado-at-midnight");
  await placeAtObjective();
  await reached(1);
  await placeAtObjective();
  await reached(2);
  await clearSearch();
  await placeAtObjective();
  await finish("fado-at-midnight");
  await shot("c11-portas-do-sol");

  // Save, reload, load.
  await showMenu();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await panel.getByText("Mission saved", { exact: false }).waitFor();
  const before = await snapshot();
  await page.reload();
  await page.waitForFunction(() => window.__lisboaQA?.mission, null, { timeout: 180_000 });
  await showMenu();
  await panel.getByRole("button", { name: "Load", exact: true }).click();
  await panel.getByText("Mission loaded", { exact: false }).waitFor();
  const saved = await snapshot();
  for (const { id } of completed) assert.ok(saved.completedMissionIds.includes(id), id);
  assert.equal(saved.moneyEur, before.moneyEur);
  assert.equal(completed.length, 10);
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "jobs.json"),
    JSON.stringify(
      { completed, saved: saved.completedMissionIds, money: saved.moneyEur },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Saved and reloaded: ${saved.completedMissionIds.length} completed, €${saved.moneyEur}`,
  );
} finally {
  await browser.close();
}
