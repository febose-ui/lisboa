import { fixtureFailures, fixtureViews } from "./fixture-policy.mjs";
// Bless a capture directory as the new visual baseline. Scene captures are
// transcoded once to quality JPEG so the regression fixture stays reviewable
// in Git without committing hundreds of megabytes of lossless screenshots:
//   node tools/visual/bless.mjs <candidate-dir> <baseline-dir> [--quality=0.85]
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  writeFile,
  rm,
  rename,
  mkdtemp,
} from "node:fs/promises";
import { join, dirname, resolve, sep } from "node:path";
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
if (!Number.isFinite(quality) || quality <= 0 || quality > 1) throw Error("Invalid JPEG quality");
const source = resolve(candidate) + sep;
const dest = resolve(baseline) + sep;
if (source.startsWith(dest) || dest.startsWith(source))
  throw Error("Candidate and fixture must be separate directories");
const metrics = await readFile(join(candidate, "capture.json"), "utf8");
const manifest = JSON.parse(metrics);
const catalogue = JSON.parse(await readFile(new URL("views.json", import.meta.url), "utf8"));
const budgets = JSON.parse(
  await readFile(new URL("../perf/budgets.json", import.meta.url), "utf8"),
);
const viewport = budgets.visualCapture.presets[manifest.preset]?.viewport;
if (!viewport) throw Error("Unknown preset");
const historical = process.argv.includes("--historical");
if (historical !== (resolve(baseline) === resolve(".cache/blessed/r0", manifest.preset)))
  throw Error("Use --historical exclusively with .cache/blessed/r0/<preset>");
const views = fixtureViews(catalogue, historical);
const ui = new Set(views.filter((view) => view.kind === "ui").map((view) => view.name + ".png"));
await mkdir(dirname(baseline), { recursive: true });
const files = (await readdir(candidate)).filter((name) => name.endsWith(".png")).sort();
const failures = fixtureFailures(manifest, files, views, manifest.preset, viewport);
if (failures.length) throw Error(failures.join(", "));
const existing = await readdir(baseline).catch((error) => {
  if (error.code === "ENOENT") return [];
  throw error;
});
if (existing.length) {
  const old = JSON.parse(await readFile(join(baseline, "capture.json"), "utf8"));
  if (
    old.preset !== manifest.preset ||
    existing.some((file) => file !== "capture.json" && !/^[a-z0-9-]+\.(jpg|png)$/i.test(file))
  )
    throw Error("Destination is not a matching visual fixture");
}
const staging = await mkdtemp(resolve(baseline) + ".new-");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto("about:blank");
  for (const name of files) {
    if (ui.has(name)) {
      await copyFile(join(candidate, name), join(staging, name));
      continue;
    }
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
      join(staging, name.replace(/\.png$/, ".jpg")),
      Buffer.from(jpeg.split(",")[1], "base64"),
    );
  }
  await writeFile(join(staging, "capture.json"), metrics);
  // Keep the previous fixture intact until all images have been encoded.
  const previous = staging + ".previous";
  let moved = false;
  try {
    await rename(baseline, previous);
    moved = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await rename(staging, baseline);
  } catch (error) {
    if (moved) await rename(previous, baseline);
    throw error;
  }
  if (moved) await rm(previous, { recursive: true });
} finally {
  await browser.close();
  await rm(staging, { recursive: true, force: true });
}
console.log(
  `blessed ${files.length + 1} files from ${candidate} into ${baseline} at JPEG quality ${quality}`,
);
