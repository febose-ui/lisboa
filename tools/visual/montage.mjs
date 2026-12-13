// Build a single-column-review contact montage for one capture directory:
//   node tools/visual/montage.mjs docs/screenshots/v0/baseline/cinematic docs/screenshots/v0/baseline-cinematic-contact.jpg
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";

const [input, output] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!input || !output) {
  console.error("Usage: node tools/visual/montage.mjs <capture-dir> <contact.jpg> [--columns=4]");
  process.exit(2);
}
const columns = Number(process.argv.find((arg) => arg.startsWith("--columns="))?.slice(10) ?? 4);
const files = (await readdir(input)).filter((name) => /\.(png|jpe?g|webp)$/i.test(name)).sort();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("about:blank");
// Send one image per evaluate call: a full 68-view capture as a single
// base64 payload exhausted the page and closed it on Medium and Ultra.
const layout = await page.evaluate(
  ({ count, columns }) => {
    const width = 2048;
    const gap = 12;
    const labelHeight = 28;
    const cellWidth = Math.floor((width - gap * (columns + 1)) / columns);
    const cellHeight = Math.round(cellWidth * 0.5625);
    const rowHeight = labelHeight + cellHeight + gap;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = gap + Math.ceil(count / columns) * rowHeight;
    const context = canvas.getContext("2d");
    context.fillStyle = "#111a19";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = "600 15px system-ui, sans-serif";
    context.textBaseline = "middle";
    window.__montage = { canvas, context };
    return { gap, labelHeight, cellWidth, cellHeight, rowHeight };
  },
  { count: files.length, columns },
);
for (const [index, name] of files.entries()) {
  const data = await readFile(join(input, name), "base64");
  const type = name.endsWith(".png")
    ? "image/png"
    : name.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";
  await page.evaluate(
    async ({ item, index, columns, layout }) => {
      const { context } = window.__montage;
      const { gap, labelHeight, cellWidth, cellHeight, rowHeight } = layout;
      const bytes = Uint8Array.from(atob(item.data), (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: item.type }));
      const x = gap + (index % columns) * (cellWidth + gap);
      const y = gap + Math.floor(index / columns) * rowHeight;
      context.fillStyle = "#f1e7d0";
      context.fillText(item.name, x, y + labelHeight / 2);
      context.fillStyle = "#000";
      context.fillRect(x, y + labelHeight, cellWidth, cellHeight);
      const scale = Math.min(cellWidth / bitmap.width, cellHeight / bitmap.height);
      const w = bitmap.width * scale;
      const h = bitmap.height * scale;
      context.drawImage(
        bitmap,
        x + (cellWidth - w) / 2,
        y + labelHeight + (cellHeight - h) / 2,
        w,
        h,
      );
      context.strokeStyle = "rgba(255,255,255,.22)";
      context.strokeRect(x, y + labelHeight, cellWidth, cellHeight);
      bitmap.close();
    },
    { item: { name: name.replace(/\.[^.]+$/, ""), data, type }, index, columns, layout },
  );
}
const sheet = await page.evaluate(() => window.__montage.canvas.toDataURL("image/jpeg", 0.86));
await browser.close();
await mkdir(dirname(output), { recursive: true });
await writeFile(output, Buffer.from(sheet.split(",")[1], "base64"));
console.log(`montage: ${output} (${files.length} views)`);
