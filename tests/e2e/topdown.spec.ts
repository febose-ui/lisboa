import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { openLisbonMap, watchErrors } from "./support/game";

test("captures a top-down frame through the integration hook", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await openLisbonMap(page);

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
