// Arrest and hospital outcomes in a live browser: node tools/play/consequences.mjs [outDir]
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/consequences";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const evidence = { errors: [], arrest: [], hospital: {} };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (error) => evidence.errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") evidence.errors.push(message.text());
  });
  await page.goto(`${origin}/?world=lisbon&qa=1`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 120_000,
    },
  );
  const canvas = page.locator("#game");
  const qa = (expression, arg) => page.evaluate(expression, arg);

  // Rua do Ouro in Baixa: sit in the car with two stars and let the patrols arrive.
  await qa(() => window.__lisboaQA.teleport(-128, -296, -2.85, true));
  await qa(() => window.__lisboaQA.crime(0.5));
  const started = Date.now();
  for (;;) {
    const sample = await qa(() => ({
      arrest: Number(document.querySelector("#game").dataset.arrest),
      outcome: document.querySelector("#game").dataset.outcome,
      level: window.__lisboaQA.police.level,
      units: window.__lisboaQA.police.units.length,
      officers: window.__lisboaQA.officers.length,
      officerNear: Number(document.querySelector("#game").dataset.officerNear),
      car: window.__lisboaQA.car,
      near: Number(document.querySelector("#game").dataset.arrestNear),
    }));
    evidence.arrest.push(sample);
    if (sample.officers > 0) evidence.sawOfficers = true;
    if (sample.outcome === "detained") break;
    // Keep the heat on while the patrols close in.
    if (sample.level < 2) await qa(() => window.__lisboaQA.crime(0.3));
    assert.ok(Date.now() - started < 150_000, "No unit detained the player");
    if (sample.arrest > 0.3 && !evidence.closing) {
      evidence.closing = true;
      await canvas.screenshot({ path: join(output, "boxed-in.png") });
    }
    await page.waitForTimeout(500);
  }
  assert.ok(evidence.sawOfficers, "No officer left a patrol car during the arrest");
  await page.waitForTimeout(1500);
  await canvas.screenshot({ path: join(output, "detained.png") });
  evidence.afterArrest = await qa(() => ({
    position: document.querySelector("#game").dataset.position,
    mode: document.querySelector("#game").dataset.mode,
    level: window.__lisboaQA.police.level,
  }));
  assert.equal(evidence.afterArrest.mode, "on-foot");
  assert.equal(evidence.afterArrest.level, 0);
  console.log("Detained and released:", JSON.stringify(evidence.afterArrest));

  await page.waitForTimeout(5500);
  await qa(() => window.__lisboaQA.injure(150));
  await page.waitForFunction(() => document.querySelector("#game").dataset.outcome === "hospital");
  await page.waitForTimeout(2500);
  await canvas.screenshot({ path: join(output, "hospital.png") });
  evidence.hospital = await qa(() => ({
    position: document.querySelector("#game").dataset.position,
    health: window.__lisboaQA.health,
  }));
  assert.equal(evidence.hospital.health, 100);
  console.log("Hospitalised and discharged:", JSON.stringify(evidence.hospital));
  assert.deepEqual(evidence.errors, []);
} finally {
  await browser.close();
  await writeFile(join(output, "consequences.json"), JSON.stringify(evidence, null, 2));
}
