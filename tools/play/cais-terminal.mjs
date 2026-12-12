// Fixed F6 proof: the Cais do Sodré concourse, gangway and pontoon are real
// walkable ground, and the Cacilhas ferry can be boarded at the new landing.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";

const output = process.argv[2] ?? ".cache/play/cais-terminal";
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

    // Approach from outside the streamed district, as in Last Ferry. A dry
    // land recovery elsewhere can have the same height as the deck.
    await page.evaluate(() => window.__lisboaQA.teleport(446, -403, 0));
    const recoveries = await page.evaluate(() => window.__lisboaQA.recoveries);
    await page.evaluate(async () => {
      await window.__lisboaQA.teleport(-801, 326, Math.PI);
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    const arrival = await page.evaluate(() => window.__lisboaQA.player.position);
    assert(Math.hypot(arrival.x + 801, arrival.z - 326) < 1, "arrival stayed at ferry marker");
    assert.equal(await page.evaluate(() => window.__lisboaQA.recoveries), recoveries);
    const poses = [];
    for (const [name, x, z, heading] of [
      ["concourse", -801, 288, Math.PI],
      ["landing", -801, 326, Math.PI],
      ["gangway", -798, 328, Math.PI],
      ["pontoon", -803, 345, Math.PI],
    ]) {
      const placed = await page.evaluate(
        async ([x, z, heading]) => {
          const qa = window.__lisboaQA;
          const result = await qa.teleport(x, z, heading);
          await new Promise((resolve) => setTimeout(resolve, 500));
          return {
            ...result,
            terrain: qa.height(x, z),
            player: { ...qa.player.position },
            offer: qa.transit?.offer,
          };
        },
        [x, z, heading],
      );
      poses.push({ name, ...placed });
      assert(
        Math.hypot(placed.player.x - x, placed.player.z - z) < 1,
        JSON.stringify({ name, ...placed }),
      );
      assert(
        placed.player.y > 0.85 && placed.player.y < 1.8,
        `${name} should stand on the terminal deck, got y=${placed.player.y}`,
      );
    }

    const boarding = await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      const reached = await qa.advanceTransit("ferry-cacilhas", "cais-do-sodre", "cacilhas");
      const before = qa.transit?.offer;
      await qa.teleport(reached.landing.x, reached.landing.z, Math.PI);
      await new Promise((resolve) => setTimeout(resolve, 500));
      return {
        reached,
        before,
        atHull: await (async () => {
          const p = qa.player.position;
          return { x: p.x, y: p.y, z: p.z };
        })(),
        offer: qa.transit?.offer,
        residualBuildings: qa
          .buildingsNear(-801, 288, 70)
          .filter(({ id }) => id.includes("39658869")),
      };
    });
    assert.equal(boarding.residualBuildings.length, 0, "generic terminal extrusion should be gone");
    assert.match(boarding.offer ?? "", /Cais do Sodré/);

    await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      await qa.view([-762, 9.5, 345], [-807, 2.2, 283]);
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(output, "terminal-water.png") });
    await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      await qa.view([-801, 2.25, 266], [-801, 2.0, 309]);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(output, "terminal-concourse.png") });
    await page.evaluate(async () => {
      const qa = window.__lisboaQA;
      await qa.view([-813, 4.2, 356], [-803, 1.2, 342]);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(output, "terminal-gangway.png") });

    const report = { poses, boarding, errors };
    await writeFile(join(output, "cais-terminal.json"), JSON.stringify(report, null, 2));
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
});
