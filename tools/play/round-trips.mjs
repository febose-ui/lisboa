import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";

const output = process.argv[2] ?? ".cache/play/round-trips";
await mkdir(output, { recursive: true });
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  const errors = [];
  const results = [];
  try {
    for (const [turn, pier, name, language] of [
      ["barreiro", "terreiro-do-paco", "Terreiro do Paço", "en"],
      ["trafaria", "belem", "Belém", "pt-PT"],
    ]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      if (process.env.LISBOA_NO_HMR)
        await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
      await page.addInitScript(
        (lang) => localStorage.setItem("lisboa:settings", JSON.stringify({ language: lang })),
        language,
      );
      await page.goto(origin + "/?world=lisbon&qa=1");
      await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
      const arrive = (stop) =>
        page.evaluate(
          ([line, stop]) => window.__lisboaQA.advanceTransit(line, stop),
          ["ferry-" + turn, stop],
        );
      const { landing } = await arrive(pier);
      const interact = () => page.keyboard.press("KeyF", { delay: 95 });
      const controls = () => page.locator("#controls").textContent();
      const shot = async (stage) => {
        await page.waitForTimeout(500);
        await page.screenshot({ path: join(output, turn + "-" + stage + ".jpg") });
      };
      await page.evaluate(({ x, z }) => window.__lisboaQA.teleport(x, z, 0), landing);
      const start = await page.evaluate(() => window.__lisboaQA.player.position);
      await page
        .waitForFunction(() => window.__lisboaQA.transit.offer, null, { timeout: 5000 })
        .catch(async (e) => {
          throw new Error(JSON.stringify({ start, landing, hint: await controls() }), { cause: e });
        });
      await shot("pier");
      const offer = await controls();
      assert.match(offer, language === "en" ? /Round trip only/ : /Apenas ida e volta/);
      await interact();
      await page.waitForFunction(() => window.__lisboaQA.transit.ride, null, { timeout: 5000 });
      const offshore = await arrive(turn);
      assert.ok(offshore && !offshore.landing);
      await interact();
      await shot("offshore");
      const hint = await controls();
      assert.match(hint, language === "en" ? /Returns to/ : /Regresso a/);
      assert.doesNotMatch(hint, /get off|F sair/);
      const ride = await page.evaluate(() => window.__lisboaQA.transit.ride);
      assert.equal(ride.canAlight, false);
      assert.equal(ride.nextStop, name);
      await arrive(pier);
      await page.waitForFunction(() => window.__lisboaQA.transit.ride?.canAlight, null, {
        timeout: 5000,
      });
      await interact();
      await page.waitForFunction(
        () => document.querySelector("#game").dataset.mode === "on-foot",
        null,
        { timeout: 5000 },
      );
      await shot("return");
      const end = await page.evaluate(() => window.__lisboaQA.player.position);
      assert.ok(Math.hypot(end.x - landing.x, end.z - landing.z) < 5);
      results.push({ turn, language, start, offer, hint, ride, end });
      console.log(turn, start, end, hint);
      await page.close();
    }
    await writeFile(
      join(output, "results.json"),
      JSON.stringify({ results, errors }, null, 2) + "\n",
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
