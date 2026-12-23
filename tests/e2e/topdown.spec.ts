import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

/**
 * Top-down capture check, gated on the W15/W13 integration hook.
 *
 * The full OSM comparison harness is `node tools/perf/topdown.mjs`; this test
 * only proves the capture interface returns a usable PNG once it exists. It
 * deliberately does not fetch OSM tiles: network access must not gate the
 * Playwright suite.
 */
test("captures a top-down frame through the integration hook", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  test.skip(
    !existsSync(new URL("../../public/lisbon/road-graph.json.gz", import.meta.url)),
    "Requires the local Lisbon build",
  );
  await bootGame(page, "/?world=lisbon");
  await dismissOnboarding(page);
  await page.keyboard.press("m");
  await expect(page.locator(".lisboa-map-canvas")).toBeVisible({ timeout: 60000 });

  const dataUrl = await page.evaluate(async () => {
    const capture = window.__lisboaQA?.captureTopDown;
    if (!capture) throw new Error("captureTopDown disappeared");
    return await capture({ minX: -300, minZ: -500, maxX: 300, maxZ: 100 }, { size: 512 });
  });

  expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  const bytes = Buffer.from(dataUrl.split(",", 2)[1] ?? "", "base64");
  expect(bytes.byteLength).toBeGreaterThan(5000);
  const output = testInfo.outputPath("topdown.png");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, bytes);
  testInfo.attachments.push({
    name: "topdown.png",
    path: output,
    contentType: "image/png",
  });
  expect(errors, errors.join("\n")).toEqual([]);
});
