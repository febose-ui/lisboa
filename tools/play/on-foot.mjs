// On-foot QA (G5): Rua Augusta crowd, punch, knock-down and cover on a GPU browser.
// node tools/play/on-foot.mjs <outDir>   (needs the dev server, LISBOA_ORIGIN or :5181)
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const out = process.argv[2] ?? "test-results/on-foot";
mkdirSync(out, { recursive: true });
const origin = process.env.LISBOA_ORIGIN ?? "http://127.0.0.1:5181";
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const qa = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const summary = { steps: [] };
const log = (step, data) => {
  summary.steps.push({ step, ...data });
  console.log(step, JSON.stringify(data));
};

await page.goto(`${origin}/?world=lisbon`);
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 180000,
});
await page.selectOption("#time-mode", "15").catch(() => {});
await page
  .locator("canvas")
  .first()
  .click({ position: { x: 640, y: 500 } });

// Rua Augusta (38.7107 N, 9.1372 W), looking south towards the arch.
const south = { x: 0.393, z: 0.919 };
await qa(([h]) => window.__lisboaQA.teleport(-18, -320, h), [Math.atan2(-south.x, -south.z)]);
await wait(10000);
const crowd = await qa(() => window.__lisboaQA.crowdNear(60));
log("crowd", { people: crowd.length, nearest: crowd.slice(0, 3) });
await shot("01-rua-augusta-street");
// Look down the street from just ahead of the player, at eye height and from above.
const standing = await qa(() => {
  const d = document.querySelector("#game").dataset;
  return { y: Number(d.playerY), position: d.position };
});
const [px, pz] = standing.position.split(",").map(Number);
for (const [name, ahead, up, look] of [
  ["02-rua-augusta-crowd-low", 4, 1.7, 60],
  ["03-rua-augusta-crowd-high", -12, 14, 70],
]) {
  const ex = px + south.x * ahead;
  const ez = pz + south.z * ahead;
  const g = (await qa(([x, z]) => window.__lisboaQA.groundAt(x, z), [ex, ez])) ?? standing.y;
  await qa(
    ([e, l]) => window.__lisboaQA.view(e, l),
    [
      [ex, g + up, ez],
      [px + south.x * look, g + 1, pz + south.z * look],
    ],
  );
  await wait(2500);
  await shot(name);
}
await qa(() => window.__lisboaQA.view(null));

// Walk, run and idle: hold W then Shift+W.
await page.keyboard.down("KeyW");
await wait(1200);
log("walk", await qa(() => window.__lisboaQA.onFoot));
await page.keyboard.down("ShiftLeft");
await wait(1200);
log("run", await qa(() => window.__lisboaQA.onFoot));
await shot("04-player-run");
await page.keyboard.up("ShiftLeft");
await page.keyboard.up("KeyW");

// Punch the nearest person.
const target = await qa(() => window.__lisboaQA.faceNearestPerson(60));
log("face", { target });
await page.keyboard.down("KeyQ");
await wait(90);
await shot("05-punch");
await page.keyboard.up("KeyQ");
await wait(500);
const afterPunch = await qa(() => ({
  onFoot: window.__lisboaQA.onFoot,
  near: window.__lisboaQA.crowdNear(4),
}));
log("punch", {
  punchesLanded: afterPunch.onFoot.punchesLanded,
  crimes: afterPunch.onFoot.crimes,
  near: afterPunch.near.slice(0, 2),
});
await shot("06-person-down");
await wait(3500);
log("after", { near: (await qa(() => window.__lisboaQA.crowdNear(30))).slice(0, 4) });

// Knocked down by a car (QA impulse) and getting up.
await qa(() => window.__lisboaQA.knockPlayer(9));
const fall = [];
for (let i = 0; i < 12; i++) {
  await wait(120);
  fall.push((await qa(() => window.__lisboaQA.onFoot)).fallAngle);
  if (i === 6) await shot("07-player-knocked-down");
}
await wait(2600);
log("knockdown", { fall, after: await qa(() => window.__lisboaQA.onFoot) });

// Cover against the nearest building wall: face it, walk up to it, press Ctrl.
await qa(() => window.__lisboaQA.teleport(-30, -380, 0));
await wait(3000);
let cover;
for (let attempt = 0; attempt < 3 && cover?.action !== "cover"; attempt++) {
  const wall = await qa(() => window.__lisboaQA.wallNear(14));
  if (!wall) break;
  const heading = Math.atan2(wall.normalX, wall.normalZ);
  await qa((h) => {
    const qaHooks = window.__lisboaQA;
    return qaHooks.faceHeading?.(h);
  }, heading);
  await page.keyboard.down("KeyW");
  for (let i = 0; i < 60; i++) {
    await wait(80);
    const near = await qa(() => window.__lisboaQA.wallNear(2));
    if (near && near.distance < 0.75) break;
  }
  await page.keyboard.up("KeyW");
  await page.keyboard.down("ControlLeft");
  await wait(120);
  await page.keyboard.up("ControlLeft");
  cover = await qa(() => window.__lisboaQA.onFoot);
}
log("cover", { action: cover?.action, cover: cover?.cover });
await page.keyboard.down("KeyD");
await wait(900);
await page.keyboard.up("KeyD");
await shot("08-cover");
log("cover-slide", await qa(() => window.__lisboaQA.onFoot));
await page.keyboard.press("ControlLeft");

summary.errors = errors;
writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 1));
console.log("errors", errors.length, errors.slice(0, 5));
await browser.close();
