import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/g8";
const args =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  if (process.env.LISBOA_NO_HMR)
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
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
  const hold = async (key, ms) => {
    await page.keyboard.down(key);
    try {
      await page.waitForTimeout(ms);
    } finally {
      await page.keyboard.up(key);
    }
  };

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

  async function placeAtObjective({ drive = false, north = 0 } = {}) {
    if (!drive) await onFoot();
    await page.evaluate(
      async ({ drive, north }) => {
        const qa = window.__lisboaQA;
        const { x, z } = qa.mission.objective.position;
        await qa.teleport(x, z - north, 0, drive);
      },
      { drive, north },
    );
  }

  async function clearSearch() {
    await onFoot();
    await page.evaluate(() => window.__lisboaQA.teleport(-5690, -1090, 0));
    await page.waitForFunction(() => window.__lisboaQA.mission.wanted.level === 0, null, {
      timeout: 36_000,
    });
  }

  async function board(line, at, destination, side) {
    await onFoot();
    const berth = await page.evaluate(
      ([line, at, destination]) => window.__lisboaQA.advanceTransit(line, at, destination),
      [line, at, destination],
    );
    assert.ok(berth, `Service ${line} stopped at ${at}`);
    await page.evaluate(
      ({ berth: { position, heading, landing }, side }) =>
        window.__lisboaQA.teleport(
          landing?.x ?? position.x + Math.cos(heading) * side,
          landing?.z ?? position.z - Math.sin(heading) * side,
          heading,
        ),
      { berth, side },
    );
    await page.keyboard.press("KeyF", { delay: 100 });
    await page.waitForFunction(
      () => document.querySelector("#game").dataset.mode === "transit",
      null,
      {
        timeout: 5000,
      },
    );
  }

  async function rideTo(line, stop) {
    const berth = await page.evaluate(
      ([line, stop]) => window.__lisboaQA.advanceTransit(line, stop),
      [line, stop],
    );
    assert.ok(berth, `Arrived at ${stop}`);
  }

  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=fast`);
  await page.waitForFunction(
    () => window.__lisboaQA?.mission && window.__lisboaQA.pedestrians.length,
  );

  await start("dispatch-at-dawn");
  await placeAtObjective();
  await reached(1);
  // A checkpoint is saved after the envelope pickup. Reloading must preserve it.
  await showMenu();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await panel.getByRole("button", { name: "Abandon", exact: true }).click();
  await panel.getByRole("button", { name: "Retry checkpoint", exact: true }).click();
  await panel.getByText("Checkpoint restored", { exact: false }).waitFor();
  await reached(1);
  await panel.locator("summary").click();
  await canvas.click({ position: { x: 620, y: 460 } });
  await placeAtObjective();
  await finish("dispatch-at-dawn");
  await canvas.screenshot({ path: join(output, "courier.png") });

  await start("baixa-getaway");
  await placeAtObjective({ drive: true });
  await reached(1);
  await clearSearch();
  await placeAtObjective();
  await finish("baixa-getaway");

  await start("yellow-line");
  await board("tram-28e", "calhariz", "martim-moniz", 6.3);
  await reached(1);
  await rideTo("tram-28e", "se");
  await reached(2);
  await canvas.screenshot({ path: join(output, "tram.png") });
  await onFoot();
  await finish("yellow-line");

  await start("april-crossing");
  for (let gate = 0; gate < 5; gate++) {
    await reached(gate);
    const staged = await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      const { x, y, z } = qa.mission.objective.position;
      return qa.stageBridge(x, y, z, Math.PI);
    });
    assert.ok(staged, `Staged bridge gate ${gate + 1}`);
  }
  await finish("april-crossing");
  await page.waitForFunction(() => window.__lisboaQA.car.onDeck >= 2);
  const bridgeWheelContacts = await page.evaluate(() => window.__lisboaQA.car.onDeck);
  await page.waitForTimeout(650);
  await canvas.screenshot({ path: join(output, "bridge.png") });

  await start("proof-in-belem");
  for (let photo = 0; photo < 2; photo++) {
    await reached(photo);
    // The survey point sits in the water. Shoot from the public promenade.
    await placeAtObjective({ north: 30 });
    await page.waitForFunction(() =>
      document.querySelector("#mission-current")?.textContent?.includes("C take photo"),
    );
    await page.keyboard.press("KeyC", { delay: 95 });
  }
  await finish("proof-in-belem");

  await start("quiet-delivery");
  await placeAtObjective();
  const corners = await page.evaluate(() => {
    const qa = window.__lisboaQA;
    const { x, z } = qa.mission.objective.position;
    return qa
      .buildingsNear(x, z, 39)
      .flatMap(({ ring }) =>
        ring.flatMap(([ax, az], index) => {
          const [bx, bz] = ring[(index + 1) % ring.length];
          const dx = bx - ax;
          const dz = bz - az;
          const length = Math.hypot(dx, dz);
          if (length < 2) return [];
          const mx = (ax + bx) / 2;
          const mz = (az + bz) / 2;
          return [-1, 1].map((side) => {
            const nx = side * (-dz / length);
            const nz = side * (dx / length);
            return {
              x: mx + nx * 2.15,
              z: mz + nz * 2.15,
              heading: Math.atan2(nx, nz),
              distance: Math.hypot(mx - x, mz - z),
            };
          });
        }),
      )
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 18);
  });
  for (const corner of corners) {
    if ((await snapshot()).objectiveIndex === 1) break;
    await page.evaluate(({ x, z, heading }) => window.__lisboaQA.teleport(x, z, heading), corner);
    await hold("KeyW", 670);
    await page.keyboard.press("KeyX", { delay: 90 });
  }
  await reached(1);
  await placeAtObjective();
  await finish("quiet-delivery");

  await start("last-ferry");
  await placeAtObjective();
  await reached(1);
  await board("ferry-cacilhas", "cais-do-sodre", "cacilhas", 0);
  await reached(2);
  // Let the ferry leave the police search area before skipping open water.
  // Advancing the timetable alone does not advance the wanted clock.
  await page.waitForFunction(
    () => {
      const qa = window.__lisboaQA;
      return qa.transit.ride?.z > 600 && qa.mission.wanted.level === 0;
    },
    null,
    { timeout: 150_000 },
  );
  await rideTo("ferry-cacilhas", "cacilhas");
  await onFoot();
  await page.waitForFunction(() => window.__lisboaQA.mission.wanted.level === 0, null, {
    timeout: 35_000,
  });
  const ashore = await page.evaluate(() => window.__lisboaQA.player.position);
  assert(Math.hypot(ashore.x + 985, ashore.z - 2150) < 3, JSON.stringify(ashore));
  await finish("last-ferry");
  await canvas.screenshot({ path: join(output, "cacilhas.png") });

  await start("the-open-ledger");
  await placeAtObjective();
  await reached(1);
  await placeAtObjective({ drive: true });
  await reached(2);
  await clearSearch();
  await placeAtObjective();
  await finish("the-open-ledger");

  await page.evaluate(() => window.__lisboaQA.teleport(-40, -8));
  await page.getByText("F collect azulejo", { exact: true }).waitFor();
  await page.keyboard.press("KeyF", { delay: 100 });
  await page.waitForFunction(() =>
    window.__lisboaQA.mission.collectibleIds.includes("azulejo-arcades"),
  );
  await showMenu();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await panel.getByText("Mission saved", { exact: false }).waitFor();
  await page.reload();
  await page.waitForFunction(() => window.__lisboaQA?.mission);
  await showMenu();
  await panel.getByRole("button", { name: "Load", exact: true }).click();
  await panel.getByText("Mission loaded", { exact: false }).waitFor();
  const saved = await snapshot();
  assert.equal(saved.completedMissionIds.length, 8);
  assert.ok(saved.collectibleIds.includes("azulejo-arcades"));
  assert.equal(saved.moneyEur, completed.at(-1).moneyEur + 20);
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "story.json"),
    JSON.stringify({ completed, bridgeWheelContacts, saved, errors }, null, 2) + "\n",
  );
} finally {
  await browser.close();
}
