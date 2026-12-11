// node tools/play/eval.mjs '<js steps json array of strings>' : runs each expression (awaited) and prints result
import { chromium } from "@playwright/test";
const steps = JSON.parse(process.argv[2]);
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("console", (m) => {
  if (["error", "warning"].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(`${origin}/?world=lisbon${process.env.LISBOA_QUERY ?? ""}`);
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 180000,
});
for (const step of steps) {
  if (step.startsWith("wait:")) {
    await page.waitForTimeout(Number(step.slice(5)));
    continue;
  }
  if (step.startsWith("shot:")) {
    await page.screenshot({ path: step.slice(5) });
    continue;
  }
  if (step.startsWith("down:")) {
    for (const k of step.slice(5).split("+")) await page.keyboard.down(k);
    continue;
  }
  if (step.startsWith("up:")) {
    for (const k of step.slice(3).split("+")) await page.keyboard.up(k);
    continue;
  }
  if (step.startsWith("press:")) {
    await page.keyboard.press(step.slice(6));
    continue;
  }
  try {
    const r = await page.evaluate(`(async () => (${step}))()`);
    console.log(">", step.slice(0, 80), "=>", JSON.stringify(r)?.slice(0, 1500));
  } catch (e) {
    console.log(">", step.slice(0, 80), "THREW", e.message.slice(0, 300));
  }
}
console.log("console:", [...new Set(errors)].slice(0, 20).join("\n") || "none");
await browser.close();
