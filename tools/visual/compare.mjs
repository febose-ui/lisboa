import { regressionLimits } from "./fixture-policy.mjs";
// Compare two visual capture directories and write diffs plus a contact sheet:
//   node tools/visual/compare.mjs docs/screenshots/v0/baseline docs/screenshots/v1/after .cache/visual/compare
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const [baselineDir, candidateDir, outDir] = positional;
if (!baselineDir || !candidateDir || !outDir) {
  console.error(
    "Usage: node tools/visual/compare.mjs <baseline> <candidate> <out> [--no-fail] [--noise]",
  );
  process.exit(2);
}
const noFail = process.argv.includes("--no-fail");
const useNoiseFloor = process.argv.includes("--noise");
const thresholdPath =
  process.argv.find((arg) => arg.startsWith("--thresholds="))?.slice(13) ??
  "tools/visual/thresholds.json";
const thresholds = JSON.parse(await readFile(thresholdPath, "utf8"));
const policy = useNoiseFloor ? thresholds.noiseFloor : regressionLimits(thresholds, "");
const source = (await readFile("tools/visual/diff-math.mjs", "utf8"))
  .replace(/^export function /gm, "function ")
  .replace(/^export const /gm, "const ");

const imagePattern = /\.(png|jpe?g|webp)$/i;
const stemOf = (name) => name.replace(imagePattern, "");
const toStemMap = (files) =>
  new Map(files.filter((name) => imagePattern.test(name)).map((name) => [stemOf(name), name]));
const baselineFiles = toStemMap(await readdir(baselineDir));
const candidateFiles = toStemMap(await readdir(candidateDir));
const names = [...baselineFiles.keys()].filter((name) => candidateFiles.has(name)).sort();
const missingInCandidate = [...baselineFiles.keys()]
  .filter((name) => !candidateFiles.has(name))
  .sort();
const extraInCandidate = [...candidateFiles.keys()]
  .filter((name) => !baselineFiles.has(name))
  .sort();
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("about:blank");
await page.evaluate((mathSource) => {
  window.__lisboaVisualDiff = new Function(
    `${mathSource}; return { compareVisual, writeDiffImage };`,
  )();
  window.__lisboaVisualRows = [];
}, source);

const rows = [];
for (const name of names) {
  const beforeName = baselineFiles.get(name);
  const afterName = candidateFiles.get(name);
  const beforeType = beforeName.endsWith(".png")
    ? "image/png"
    : beforeName.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";
  const afterType = afterName.endsWith(".png")
    ? "image/png"
    : afterName.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";
  const before = await readFile(join(baselineDir, beforeName), "base64");
  const after = await readFile(join(candidateDir, afterName), "base64");
  const result = await page.evaluate(
    async ({ beforeData, afterData, viewName, beforeType, afterType }) => {
      async function decode(data, type) {
        const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type }));
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        return { canvas, image: context.getImageData(0, 0, canvas.width, canvas.height) };
      }
      const first = await decode(beforeData, beforeType);
      const second = await decode(afterData, afterType);
      const normaliseCompression = async (decoded) => {
        // Blessed fixtures are JPEG so the repository stays reviewable. Round
        // both sides through the same encoder before measuring; otherwise the
        // calçada and water high-frequency detail is dominated by static JPEG
        // quantisation noise rather than the candidate render.
        const jpeg = decoded.canvas.toDataURL("image/jpeg", 0.85);
        const image = new Image();
        image.src = jpeg;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = decoded.canvas.width;
        canvas.height = decoded.canvas.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height);
      };
      const downsample = (image, width, height) => {
        const scale = 0.5;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        const source = document.createElement("canvas");
        source.width = width;
        source.height = height;
        source.getContext("2d").putImageData(image, 0, 0);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height);
      };
      const api = window.__lisboaVisualDiff;
      if (
        first.canvas.width !== second.canvas.width ||
        first.canvas.height !== second.canvas.height
      )
        throw new Error(viewName + " viewport changed");
      // A blessed JPEG already carries one generation of quantisation.
      // Encode the PNG side exactly once, never re-encode the fixture.
      const firstNormal =
        beforeType === afterType || beforeType === "image/jpeg"
          ? first.image
          : await normaliseCompression(first);
      const secondNormal =
        beforeType === afterType || afterType === "image/jpeg"
          ? second.image
          : await normaliseCompression(second);
      const metrics = api.compareVisual(
        downsample(firstNormal, first.canvas.width, first.canvas.height),
        downsample(secondNormal, second.canvas.width, second.canvas.height),
      );
      const diffCanvas = document.createElement("canvas");
      diffCanvas.width = first.canvas.width;
      diffCanvas.height = first.canvas.height;
      const context = diffCanvas.getContext("2d");
      const diff = context.createImageData(diffCanvas.width, diffCanvas.height);
      api.writeDiffImage(first.image, second.image, diff);
      context.putImageData(diff, 0, 0);
      // Retain only sheet-sized previews. Full Ultra pairs and diffs would
      // otherwise keep several gigabytes of canvas backing stores alive.
      function preview(source) {
        const thumb = document.createElement("canvas");
        thumb.height = Math.min(214, source.height);
        thumb.width = Math.round((source.width * thumb.height) / source.height);
        thumb.getContext("2d").drawImage(source, 0, 0, thumb.width, thumb.height);
        return thumb;
      }
      window.__lisboaVisualRows.push({
        name: viewName,
        before: preview(first.canvas),
        after: preview(second.canvas),
        diff: preview(diffCanvas),
        metrics,
      });
      return { metrics, diffPng: diffCanvas.toDataURL("image/png") };
    },
    { beforeData: before, afterData: after, viewName: name, beforeType, afterType },
  );
  await writeFile(
    join(outDir, `${name}-diff.png`),
    Buffer.from(result.diffPng.split(",")[1], "base64"),
  );
  const limits = useNoiseFloor ? policy : regressionLimits(thresholds, name);
  const failures = [];
  if (result.metrics.lumaCorrelation < limits.lumaCorrelationMin)
    failures.push(
      `lumaCorrelation ${result.metrics.lumaCorrelation.toFixed(4)} < ${limits.lumaCorrelationMin}`,
    );
  if (result.metrics.lumaMeanAbsDifference > limits.lumaMeanAbsDifferenceMax)
    failures.push(
      `lumaMeanAbsDifference ${result.metrics.lumaMeanAbsDifference.toFixed(2)} > ${limits.lumaMeanAbsDifferenceMax}`,
    );
  if (result.metrics.rgbMeanAbsDifference > limits.rgbMeanAbsDifferenceMax)
    failures.push(
      `rgbMeanAbsDifference ${result.metrics.rgbMeanAbsDifference.toFixed(2)} > ${limits.rgbMeanAbsDifferenceMax}`,
    );
  if (result.metrics.changedPixelRatio > limits.changedPixelRatioMax)
    failures.push(
      `changedPixelRatio ${result.metrics.changedPixelRatio.toFixed(4)} > ${limits.changedPixelRatioMax}`,
    );
  rows.push({ name, metrics: result.metrics, limits, failures });
  console.log(
    `${name}: corr=${result.metrics.lumaCorrelation.toFixed(4)} lumaΔ=${result.metrics.lumaMeanAbsDifference.toFixed(2)} rgbΔ=${result.metrics.rgbMeanAbsDifference.toFixed(2)} changed=${(result.metrics.changedPixelRatio * 100).toFixed(1)}%${failures.length ? " FAIL" : ""}`,
  );
}

const sheet = await page.evaluate(() => {
  const rows = window.__lisboaVisualRows;
  const width = 2048;
  const gap = 14;
  const labelHeight = 34;
  const imageHeight = Math.min(
    214,
    Math.floor(16000 / Math.max(1, rows.length)) - labelHeight - gap,
  );
  const imageWidth = Math.floor((width - gap * 4) / 3);
  const rowHeight = labelHeight + imageHeight + gap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.max(rowHeight + gap, rows.length * rowHeight + gap);
  const context = canvas.getContext("2d");
  context.fillStyle = "#111a19";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.font = "600 17px system-ui, sans-serif";
  context.textBaseline = "middle";
  rows.forEach((row, index) => {
    const y = gap + index * rowHeight;
    context.fillStyle = "#f1e7d0";
    context.fillText(
      `${row.name}  ·  corr ${row.metrics.lumaCorrelation.toFixed(4)}  ·  RGB Δ ${row.metrics.rgbMeanAbsDifference.toFixed(2)}`,
      gap,
      y + labelHeight / 2,
    );
    const draw = (source, x) => {
      context.fillStyle = "#000";
      context.fillRect(x, y + labelHeight, imageWidth, imageHeight);
      const scale = Math.min(imageWidth / source.width, imageHeight / source.height);
      const w = source.width * scale;
      const h = source.height * scale;
      context.drawImage(
        source,
        x + (imageWidth - w) / 2,
        y + labelHeight + (imageHeight - h) / 2,
        w,
        h,
      );
      context.strokeStyle = "rgba(255,255,255,.25)";
      context.strokeRect(x, y + labelHeight, imageWidth, imageHeight);
    };
    draw(row.before, gap);
    draw(row.after, gap * 2 + imageWidth);
    draw(row.diff, gap * 3 + imageWidth * 2);
  });
  return canvas.toDataURL("image/jpeg", 0.86);
});
await writeFile(join(outDir, "contact-sheet.jpg"), Buffer.from(sheet.split(",")[1], "base64"));
await browser.close();

for (const name of missingInCandidate)
  rows.push({ name, missing: true, failures: ["missing in candidate capture"] });
for (const name of extraInCandidate)
  rows.push({ name, missing: true, failures: ["missing in baseline"] });
if (!names.length) rows.push({ name: "capture", missing: true, failures: ["no matching images"] });
const report = {
  version: 1,
  baselineDir,
  candidateDir,
  thresholds: policy,
  compared: rows.filter((row) => !row.missing).length,
  missingInCandidate,
  extraInCandidate,
  failures: rows
    .filter((row) => row.failures?.length)
    .map(({ name, failures }) => ({ name, failures })),
  rows,
};
await writeFile(join(outDir, "compare.json"), JSON.stringify(report, null, 2) + "\n");
console.log(`contact sheet: ${join(outDir, "contact-sheet.jpg")}`);
if (missingInCandidate.length) console.error("missing:", missingInCandidate.join(", "));
if (!noFail && report.failures.length) {
  console.error(`visual comparison failed for ${report.failures.length} view(s)`);
  process.exit(1);
}
