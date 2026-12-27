/** Verify the packaged game has no runtime network dependency beyond static HTTP. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";
const output = process.argv[2] ?? ".cache/play/offline";
await mkdir(output, { recursive: true });
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(90000);
    const errors = [],
      fetched = new Set(),
      external = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ["data:", "blob:"].includes(url.protocol))
        return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.origin !== origin) return;
      fetched.add(url.pathname);
      if (response.status() >= 400) errors.push(url.pathname + " " + response.status());
    });
    const shot = (name) => page.screenshot({ path: join(output, name + ".jpg"), quality: 84 });
    await page.goto(origin + "/");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.screen === "title");
    assert(!fetched.has("/@vite/client"), "Use a production preview, not a development server");
    const recommendation = await page.locator(".graphics-tip strong").innerText();
    assert.match(recommendation, /Fast|Balanced|Cinematic/i);
    await shot("title");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector("#game").dataset.screen === "play");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1000);
    await page.keyboard.up("KeyW");
    await shot("street");
    await page.keyboard.press("KeyM");
    await page.locator('[data-map="open"]').waitFor();
    await page.waitForTimeout(600);
    await shot("map");
    await page.keyboard.press("KeyM");
    assert(fetched.has("/lisbon/manifest.json"));
    assert([...fetched].some((p) => p.endsWith(".wasm")));
    assert(fetched.has("/lisbon/almada/map.json"), "Generate the Almada pack before building");
    assert([...fetched].some((p) => p.startsWith("/lisbon/chunks/")));
    const report = { recommendation, localFiles: fetched.size, errors, external };
    console.log(report);
    await writeFile(join(output, "offline.json"), JSON.stringify(report, null, 2) + "\n");
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
  } finally {
    await browser.close();
  }
});
