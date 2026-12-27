// Measure the live effect of switching graphics presets without reloading.
// Requires a running server in LISBOA_ORIGIN (or the usual local preview port).
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";

const out = process.argv.find((arg) => arg.startsWith("--out="))?.slice(6);
const names = (
  process.argv.find((arg) => arg.startsWith("--views="))?.slice(8) ??
  "praca-overview,rua-augusta-day,alfama-lane,graca-skyline"
).split(",");
const views = JSON.parse(await readFile("tools/visual/views.json", "utf8"));
const specs = names.map((name) => {
  const spec = views.find((view) => view.name === name);
  if (!spec?.eye || !spec.look) throw new Error("fixed scene view missing: " + name);
  return spec;
});
const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
const browser = await chromium.launch({ args: gpuArgs });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(60_000);
  await page.goto(`${origin}/?world=lisbon&qa=1&profile=1&gfx=high&daySeconds=86400&traffic=0`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 180_000 },
  );
  async function settle() {
    await page.waitForFunction(
      () => {
        const streaming = window.__lisboaQA?.streaming;
        return streaming && streaming.inFlight === 0 && streaming.queued === 0;
      },
      null,
      { timeout: 45_000 },
    );
    await page.waitForTimeout(1200);
  }
  for (const spec of specs) {
    await page.evaluate(async (view) => {
      const qa = window.__lisboaQA;
      qa.freeze(false);
      qa.setWeather(view.weather ?? "clear");
      if (view.hour !== undefined) qa.setHour(view.hour);
      await qa.teleport(view.x, view.z, view.heading ?? 0, false, 0);
      qa.freeze(true);
      await qa.view(view.eye, view.look);
    }, spec);
    await settle();
    const rows = [];
    for (const preset of ["low", "medium", "high", "ultra"]) {
      await page.locator("#graphics-mode").selectOption(preset);
      await settle();
      const row = await page.evaluate(async () => {
        const qa = window.__lisboaQA;
        qa.resetProfile();
        const gpu = await qa.measureGpuFenced(45);
        const info = qa.rendererInfo();
        return {
          quality: document.querySelector("#game")?.dataset.graphics,
          draws: info.passes?.scene?.calls ?? 0,
          triangles: info.passes?.scene?.triangles ?? 0,
          postDraws: info.passes?.post?.calls ?? 0,
          gpuMs: gpu?.totalMs ?? null,
          gpuPasses: gpu?.passes ?? {},
          scale: document.querySelector("#game")?.dataset.renderScale ?? null,
          chunks: qa.streaming.loaded,
        };
      });
      rows.push({ preset, ...row });
    }
    results.push({ view: spec.name, rows });
    console.log(
      spec.name,
      rows
        .map(
          (row) =>
            `${row.preset}: ${row.draws} draws ${Math.round(row.triangles / 1000)}k tris ${row.gpuMs?.toFixed(2) ?? "n/a"} ms`,
        )
        .join(" | "),
    );
  }
  const report = {
    origin,
    viewport: "1920x1080",
    method:
      "live #graphics-mode changes without reload; 45 fenced frames per preset after streaming settles",
    results,
  };
  if (out) await writeFile(out, JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
