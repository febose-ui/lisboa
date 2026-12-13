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
    shade: [116, 526, 20, 32],
    note: "Open paving and the inside of one west-wing arcade bay (R3, 9f01385+). Different planes.",
  },
  "praca-arch": {
    lit: [600, 900, 300, 60],
    shade: [145, 550, 80, 60],
    note: "Open paving and the inside of the nearest arcade bay. Different planes.",
  },
  "rua-augusta-day": {
    lit: [1090, 710, 105, 45],
    shade: [1440, 710, 105, 45],
    note: "Opposite sides of the paving at equal depth.",
  },
  "alfama-lane": {
    lit: [100, 820, 300, 60],
    shade: [560, 730, 240, 30],
    note: "Open setts and the solid core of the street-tree shadow on the same pavement (R3, 9f01385+).",
  },
  "graca-skyline": {
    lit: [715, 860, 45, 30],
    shade: [790, 940, 50, 40],
    note: "One flat roof below the miradouro, about 60 m out: its sunlit half and the core of a cast shadow (R3, 9f01385+).",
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
