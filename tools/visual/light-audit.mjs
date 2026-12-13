// Fixed 1080p crops, specified in native pixels. Keep weak comparisons
// labelled and never select boxes by searching for the desired ratio.
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { regionLight } from "./diff-math.mjs";
const dir = process.argv[2];
const regions = {
  "praca-overview": {
    lit: [546, 704, 304, 30],
    shade: [144, 538, 18, 17],
    note: "Open paving and shaded arcade reveal. Different planes.",
  },
  "rua-augusta-day": {
    lit: [1090, 710, 105, 45],
    shade: [1440, 710, 105, 45],
    note: "Opposite sides of the paving at equal depth.",
  },
  "alfama-lane": {
    lit: [590, 660, 130, 50],
    shade: [744, 606, 24, 5],
    note: "No broad paving shadow at baseline. Narrow verge sample is provisional.",
  },
  "graca-skyline": {
    lit: [683, 648, 52, 16],
    shade: [623, 676, 58, 14],
    note: "Terrace paving and shade below the retaining wall.",
  },
};
const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  const page = await browser.newPage();
  for (const [name, region] of Object.entries(regions)) {
    const png = await readFile(join(dir, name + ".png"), "base64");
    const values = await page.evaluate(
      async ({ png, measure, region }) => {
        const bitmap = await createImageBitmap(
          await (await fetch("data:image/png;base64," + png)).blob(),
        );
        if (bitmap.width !== 1920 || bitmap.height !== 1080)
          throw new Error("Expected 1080p High capture");
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const sample = new Function("return (" + measure + ")")();
        const lit = sample(pixels, region.lit),
          shade = sample(pixels, region.shade);
        return { lit, shade, ratio: lit.mean / shade.mean, ev: Math.log2(lit.mean / shade.mean) };
      },
      { png, measure: regionLight.toString(), region },
    );
    console.log(JSON.stringify({ name, boxes: region, ...values }));
  }
} finally {
  await browser.close();
}
