// Service integration in the live city. QA supplies travel and seed funds only.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";

const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const remap = process.argv.includes("--remap");
const output =
  process.argv.slice(2).find((arg) => arg !== "--remap") ?? ".cache/play/neighbourhood";
const phoneKey = remap ? "KeyC" : "KeyP";
const photoKey = remap ? "KeyP" : "KeyC";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : [],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  page.setDefaultTimeout(16000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const key = async (code) => {
    await page.keyboard.press(code, { delay: 75 });
    await page.waitForTimeout(300);
  };
  const shot = async (name) => page.screenshot({ path: join(output, name + ".jpg"), quality: 84 });
  const ready = async () =>
    page.waitForFunction(
      () => window.__lisboaQA?.mission && window.__lisboaQA.pedestrians.length,
      null,
      { timeout: 100000 },
    );
  const qa = (k) => page.evaluate((k) => window.__lisboaQA[k], k);
  const go = async (x, z, h = 0, drive = false) => {
    await page.evaluate((a) => window.__lisboaQA.teleport(...a), [x, z, h, drive]);
    await page.waitForTimeout(700);
  };
  const service = async (id, x, z) => {
    console.log("Visiting", id);
    await go(x, z);
    await page.waitForFunction((id) => window.__lisboaQA.places.some((p) => p.id === id), id);
    const p = (await qa("places")).find((p) => p.id === id);
    await go(
      p.door.x - Math.sin(p.heading) * 1.6,
      p.door.z - Math.cos(p.heading) * 1.6,
      p.heading + Math.PI,
    );
    await key("KeyF");
    await page.waitForFunction(
      (id) => window.__lisboaQA.interior?.id === id && !window.__lisboaQA.fading,
      id,
    );
    await key("Digit1");
    if (remap && (id === "folha" || id === "pistao")) {
      const notice = await page.locator(".drive-notice").innerText();
      assert.match(notice, id === "folha" ? / · P · 12 €/ : / · C para pedir a entrega/);
      await shot("hint-" + id);
    }
    if (id === "pistao") await key("Digit2");
    await shot(id);
    await key("KeyF");
    await page.waitForFunction(() => !window.__lisboaQA.interior && !window.__lisboaQA.fading);
  };
  const contact = async (id, screenshot) => {
    await key(phoneKey);
    const button = page.locator('[data-contact="' + id + '"]');
    await button.waitFor();
    if (remap && id === "assignment") {
      assert.match(await button.textContent(), /Fotografia · P · 12 €/);
      await shot("hint-phone");
    }
    if (screenshot) await shot(screenshot);
    await button.click();
    await page.waitForTimeout(600);
  };
  await page.goto(origin + "/?world=lisbon&qa=1&gfx=medium&hour=15");
  await ready();
  if (remap) {
    await key("Escape");
    await page.locator('[data-view="pause"] [data-action="settings"]').click();
    await page.locator('[data-tab="language"]').click();
    await page.locator('.game-menu [name="language"]').selectOption("pt-PT");
    await page.locator('[data-tab="bindingTitle"]').click();
    for (const [command, binding] of [
      ["KeyC", "KeyP"],
      ["KeyM", "KeyU"],
    ]) {
      await page.locator('[data-key="' + command + '"]').click();
      await page.keyboard.press(binding);
    }
    await key("Escape");
    await key("Escape");
    await key("KeyT");
    assert.match(await page.locator(".drive-notice").innerText(), /mapa \(U e depois/);
    await shot("hint-map");
  }
  await page.evaluate(() => window.__lisboaQA.addMoney(100));
  const balance = await qa("money");
  await service("candeia", 268, -262);
  await service("linha", -346, -328);
  await service("folha", -158, -455);
  await contact("assignment");
  await page.locator('[data-map="open"]').waitFor();
  await shot("assignment");
  await key(remap ? "KeyU" : "KeyM");
  await go(2, 10);
  await key(photoKey);
  assert.equal(await qa("money"), balance + 12);
  await key(photoKey);
  assert.equal(await qa("money"), balance + 12);
  await service("pistao", -302, -148);
  assert.equal(await qa("money"), balance + 12 - 85);
  await contact("repaint", "phone");
  assert.equal(await qa("money"), balance + 12 - 90);
  await page.locator("#mission-panel summary").click();
  await page.locator("#mission-save").click();
  await page.reload();
  await ready();
  await page.locator("#mission-panel summary").click();
  await page.locator("#mission-load").click();
  if (await page.locator("#mission-panel[open]").count())
    await page.locator("#mission-panel summary").click();
  await page.waitForFunction(() => document.querySelector("#game").dataset.jacket === "1");
  const musician = (await qa("buskers")).find((spot) => spot.playing);
  assert(musician, "A concert is nearby in the afternoon");
  await go(musician.x, musician.z);
  const previously = await qa("money");
  await contact("music");
  assert.equal(await qa("money"), previously + 4);
  await shot("concert");
  await contact("music");
  assert.equal(await qa("money"), previously + 4);
  await go(-60, -250);
  await contact("deliver", "saved");
  const car = await qa("car");
  console.log("Delivered", car);
  assert.equal(car.colour, 0x216c71);
  await shot("delivery");
  await go(-60, -250, 0, true);
  await contact("store");
  assert.deepEqual(errors, []);
  const result = {
    balance: await qa("money"),
    jacket: await page.locator("#game").getAttribute("data-jacket"),
    car,
    errors,
  };
  await writeFile(join(output, "neighbourhood.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(result);
} finally {
  await browser.close();
}
