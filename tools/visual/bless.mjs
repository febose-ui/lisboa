// Bless a capture directory as the new visual baseline. PNG captures are
// transcoded once to quality JPEG so the regression fixture stays reviewable
// in Git without committing hundreds of megabytes of lossless screenshots:
//   node tools/visual/bless.mjs <candidate-dir> <baseline-dir> [--quality=0.85]
import { mkdir, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const [candidate, baseline] = positional;
if (!candidate || !baseline) {
  console.error(
    "Usage: node tools/visual/bless.mjs <candidate-dir> <baseline-dir> [--quality=0.85]",
  );
  process.exit(2);
}
const quality = Number(process.argv.find((arg) => arg.startsWith("--quality="))?.slice(10) ?? 0.85);
await rm(baseline, { recursive: true, force: true });
await mkdir(baseline, { recursive: true });
const files = (await readdir(candidate)).filter((name) => name.endsWith(".png")).sort();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("about:blank");
let copied = 0;
for (const name of files) {
  const data = await readFile(join(candidate, name), "base64");
  const jpeg = await page.evaluate(
    async ({ data, quality }) => {
      const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      bitmap.close();
      return canvas.toDataURL("image/jpeg", quality);
    },
    { data, quality },
  );
  await writeFile(
    join(baseline, name.replace(/\.png$/, ".jpg")),
    Buffer.from(jpeg.split(",")[1], "base64"),
  );
  copied++;
}
await browser.close();
try {
  const metrics = await readFile(join(candidate, "capture.json"), "utf8");
  await writeFile(join(baseline, "capture.json"), metrics);
  copied++;
} catch {
  // Metrics are useful but optional.
}
console.log(
  `blessed ${copied} files from ${candidate} into ${baseline} at JPEG quality ${quality}`,
);
