// R7 C12 playthrough: node tools/play/interiors.mjs [output-directory]
// Enters and leaves every enterable place in the real Lisbon build with real
// key presses and checks the rules on the way:
// - Café Ribeira Velha: F at the door fades in; 1 buys a bica (−€1.50, +25
//   health); 2 takes the next job from the board; F leaves onto the pavement.
//   While wanted, the café keeps its door shut.
// - Casa da Inês: entered while wanted, out of sight; 1 sleeps to the next
//   morning or evening, heals, clears the heat and saves; F leaves.
// - Pinturas Martim: stopping in the bay while wanted drives the car inside
//   for the repaint and back out in its new colour.
// Every fade is timed, and the frame times across each transition are
// recorded. Viewport screenshots only.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/c12";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(60_000);
  const errors = [];
  if (process.env.LISBOA_NO_HMR)
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const canvas = page.locator("#game canvas").first();
  const shot = (name) => canvas.screenshot({ path: join(output, `${name}.png`) });
  const qa = (key) => page.evaluate((key) => window.__lisboaQA[key], key);
  const controls = () => page.locator("#controls").textContent();
  const report = { transitions: [] };

  /** Records frame times while `action` runs, until the fade settles. */
  async function transition(name, action, settled, arg = null) {
    await page.evaluate(() => {
      const times = [];
      let last = performance.now();
      window.__c12Frames = times;
      const tick = (now) => {
        times.push(now - last);
        last = now;
        if (window.__c12Frames === times) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const started = Date.now();
    await action();
    await page.waitForFunction(settled, arg, { timeout: 30_000 });
    await page.waitForFunction(() => !window.__lisboaQA.fading);
    const seconds = (Date.now() - started) / 1000;
    const frames = await page.evaluate(() => {
      const times = window.__c12Frames.slice(1);
      window.__c12Frames = undefined;
      return times;
    });
    const worst = Math.max(...frames);
    report.transitions.push({
      name,
      seconds: +seconds.toFixed(2),
      frames: frames.length,
      worstFrameMs: +worst.toFixed(1),
    });
    console.log(
      `${name}: ${seconds.toFixed(2)} s, ${frames.length} frames, worst ${worst.toFixed(1)} ms`,
    );
  }

  /** Waits for the place to be fitted and stands 1.6 m in front of its door, facing it. */
  async function approach(id, anchor) {
    await page.evaluate(([x, z]) => window.__lisboaQA.teleport(x, z, 0), anchor);
    await page.waitForFunction(
      (id) => window.__lisboaQA.places.some((place) => place.id === id),
      id,
      { timeout: 60_000 },
    );
    const place = await page.evaluate(
      (id) => window.__lisboaQA.places.find((candidate) => candidate.id === id),
      id,
    );
    const h = place.heading;
    await page.evaluate(
      ([x, z, h]) => window.__lisboaQA.teleport(x, z, h),
      [place.door.x - Math.sin(h) * 1.6, place.door.z - Math.cos(h) * 1.6, h + Math.PI],
    );
    await page.waitForTimeout(900);
    return place;
  }
  async function enter(id, name) {
    await transition(
      `enter ${id}`,
      () => page.keyboard.press("KeyF", { delay: 60 }),
      (id) => window.__lisboaQA.interior?.id === id,
      id,
    );
    assert.equal((await qa("interior"))?.id, id);
    assert.match(await controls(), new RegExp(name));
  }
  async function leave(place) {
    await transition(
      `leave ${place.id}`,
      () => page.keyboard.press("KeyF", { delay: 60 }),
      () => !window.__lisboaQA.interior,
    );
    const position = (await qa("player")).position;
    const away = Math.hypot(position.x - place.door.x, position.z - place.door.z);
    assert.ok(away < 2, `back at the door (${away.toFixed(2)} m)`);
    assert.equal(await page.locator("#game").getAttribute("data-mode"), "on-foot");
  }

  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=fast&hour=14`);
  await page.waitForFunction(
    () => window.__lisboaQA?.mission && window.__lisboaQA.pedestrians.length,
    null,
    { timeout: 180_000 },
  );
  await canvas.click({ position: { x: 620, y: 460 } });
  await page.evaluate(() => window.__lisboaQA.addMoney(400));

  // Café Ribeira Velha.
  const cafe = await approach("cafe-ribeira-velha", [-60, -150]);
  console.log(`Café door at ${cafe.door.x.toFixed(1)}, ${cafe.door.z.toFixed(1)}`);
  assert.match(await controls(), /F enter Café Ribeira Velha/);
  await shot("c12-cafe-door");
  await enter("cafe-ribeira-velha", "Café Ribeira Velha");
  await page.waitForTimeout(300);
  await shot("c12-cafe-inside");
  await page.evaluate(() => window.__lisboaQA.injure(40));
  const beforeCoffee = { health: await qa("health"), money: await qa("money") };
  await page.keyboard.press("Digit1", { delay: 60 });
  await page.waitForFunction((h) => window.__lisboaQA.health > h, beforeCoffee.health);
  const afterCoffee = { health: await qa("health"), money: await qa("money") };
  assert.equal(afterCoffee.health - beforeCoffee.health, 25);
  assert.equal(+(beforeCoffee.money - afterCoffee.money).toFixed(2), 1.5);
  console.log(
    `Bica: health ${beforeCoffee.health} → ${afterCoffee.health}, €${beforeCoffee.money} → €${afterCoffee.money}`,
  );
  await page.keyboard.press("Digit2", { delay: 60 });
  await page.waitForFunction(() => window.__lisboaQA.mission.mission.status === "active");
  const job = (await qa("mission")).missionId;
  console.log(`Jobs board: ${job}`);
  await shot("c12-cafe-jobs-board");
  // While inside, the street does not move the player.
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(600);
  await page.keyboard.up("KeyW");
  assert.equal((await qa("interior"))?.id, "cafe-ribeira-velha");
  await leave(cafe);
  await page.waitForTimeout(400);
  await shot("c12-cafe-left");
  await page.locator("#mission-abandon").evaluate((button) => button.click());

  // Wanted: the café refuses.
  const level = await page.evaluate(() => window.__lisboaQA.crime(0.3));
  assert.ok(level > 0, "wanted");
  await approach("cafe-ribeira-velha", [-60, -150]);
  await page.keyboard.press("KeyF", { delay: 60 });
  await page.waitForTimeout(900);
  assert.equal(await qa("interior"), undefined, "café refuses the wanted");
  console.log(`Café while wanted: refused (${await controls()})`);

  // Casa da Inês, while wanted and out of sight.
  const casa = await approach("casa-ines", [233, -753]);
  console.log(`Safe house door at ${casa.door.x.toFixed(1)}, ${casa.door.z.toFixed(1)}`);
  await page.evaluate(() => window.__lisboaQA.crime(0.25));
  await shot("c12-safehouse-door");
  for (let attempt = 0; attempt < 6 && !(await qa("interior")); attempt++) {
    await page.keyboard.press("KeyF", { delay: 60 });
    await page.waitForTimeout(1200);
  }
  assert.equal((await qa("interior"))?.id, "casa-ines", "safe house lets the wanted in");
  await page.waitForFunction(() => !window.__lisboaQA.fading);
  const wantedInside = (await qa("mission")).wanted.level;
  assert.ok(wantedInside > 0, "still wanted on entering");
  await page.waitForTimeout(300);
  await shot("c12-safehouse-inside");
  const hourBefore = await qa("hour");
  await page.evaluate(() => window.__lisboaQA.injure(30));
  await transition(
    "sleep casa-ines",
    () => page.keyboard.press("Digit1", { delay: 60 }),
    (before) => Math.abs(window.__lisboaQA.hour - before) > 1,
    hourBefore,
  ).catch(async (error) => {
    throw new Error(`${error.message}; hour ${await qa("hour")}`);
  });
  const slept = await page.evaluate(() => ({
    hour: window.__lisboaQA.hour,
    health: window.__lisboaQA.health,
    wanted: window.__lisboaQA.mission.wanted.level,
    shown: window.__lisboaQA.police.level,
    saved: Boolean(localStorage.getItem("lisboa-gameplay-v1")),
  }));
  console.log(
    `Slept: ${hourBefore.toFixed(2)} h → ${slept.hour.toFixed(2)} h, health ${slept.health}, wanted ${slept.wanted}, saved ${slept.saved}`,
  );
  // The next 08:00 or 20:00 at least six hours on: 14:06 sleeps through to 08:00.
  const rested = (((slept.hour - hourBefore) % 24) + 24) % 24;
  assert.ok(
    [8, 20].some((h) => Math.abs(slept.hour - h) < 0.2) && rested >= 6,
    `wakes at 08:00 or 20:00, six hours on (${slept.hour})`,
  );
  assert.equal(slept.health, 100);
  assert.equal(slept.wanted, 0);
  // The HUD's stars follow (the police response used to keep its old level on foot).
  await page.waitForFunction(() => window.__lisboaQA.police.level === 0, null, { timeout: 2000 });
  assert.ok(slept.saved);
  await page.waitForTimeout(400);
  await shot("c12-safehouse-morning");
  await leave(casa);
  await page.waitForTimeout(500);
  await shot("c12-safehouse-left");

  // Pinturas Martim: the repaint bay.
  await page.evaluate(() => window.__lisboaQA.teleport(60, -800, 0));
  await page.waitForFunction(() =>
    window.__lisboaQA.garages.some((garage) => garage.id === "oficina-mouraria"),
  );
  const garage = await page.evaluate(() =>
    window.__lisboaQA.garages.find((candidate) => candidate.id === "oficina-mouraria"),
  );
  const repaintsBefore = await qa("repaints");
  const paintBefore = (await qa("car"))?.colour;
  {
    const tx = Math.cos(garage.heading);
    const tz = -Math.sin(garage.heading);
    const { x, z } = garage.bay;
    await page.evaluate(
      ([sx, sz, h]) => window.__lisboaQA.teleport(sx, sz, h, true),
      [x + tx * 20, z + tz * 20, Math.atan2(tx, tz)],
    );
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__lisboaQA.crime(0.2));
    for (let d = 20; d >= 0; d -= 4) {
      await page.evaluate(
        ([sx, sz, h]) => window.__lisboaQA.teleport(sx, sz, h, true),
        [x + tx * d, z + tz * d, Math.atan2(tx, tz)],
      );
      await page.waitForTimeout(350);
    }
  }
  await page.waitForFunction(() => window.__lisboaQA.interior?.kind === "garage", null, {
    timeout: 20_000,
  });
  await page.waitForFunction(() => !window.__lisboaQA.fading);
  await page.waitForTimeout(300);
  await shot("c12-garage-inside");
  await transition(
    "repaint oficina-mouraria",
    async () => {},
    (before) => window.__lisboaQA.repaints > before && !window.__lisboaQA.interior,
    repaintsBefore,
  );
  assert.ok((await qa("repaints")) > repaintsBefore, "repainted");
  assert.equal(await qa("interior"), undefined, "back on the street");
  const paintAfter = (await qa("car"))?.colour;
  console.log(`Repaint: ${paintBefore} → ${paintAfter}`);
  assert.notEqual(paintAfter, paintBefore);
  await page.waitForTimeout(400);
  await shot("c12-garage-out");

  assert.deepEqual(errors, []);
  report.places = (await qa("places")).map(({ id, kind, door, heading }) => ({
    id,
    kind,
    door: { x: +door.x.toFixed(2), z: +door.z.toFixed(2) },
    heading: +heading.toFixed(3),
  }));
  report.coffee = { before: beforeCoffee, after: afterCoffee };
  report.job = job;
  report.sleep = { from: +hourBefore.toFixed(2), ...slept };
  report.repaint = { from: paintBefore, to: paintAfter };
  await writeFile(join(output, "interiors.json"), JSON.stringify(report, null, 2) + "\n");
  console.log("Interiors: all enter and exit checks passed");
} finally {
  await browser.close();
}
