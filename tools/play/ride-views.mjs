// Close-ups of moving transit: node tools/play/ride-views.mjs <outDir> [hour]
import { chromium } from "@playwright/test";
const [out, hour] = process.argv.slice(2);
const origin = process.env.LISBOA_ORIGIN ?? "http://127.0.0.1:5181";
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`${origin}/?world=lisbon`);
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 90000,
});
if (hour)
  await page.evaluate((value) => {
    const select = document.getElementById("time-mode");
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }, hour);
for (const [key, side, back, up, look] of [
  ["tram", 4.5, -9, 2.6, 1.6],
  ["bica", 5, -9, 3, 1.4],
  ["ferry", 24, -34, 9, 4],
]) {
  const place = () =>
    page.evaluate(
      ([key, side, back, up, look]) => {
        const qa = window.__lisboaQA;
        let group;
        qa.scene.getObjectByName("lisbon-transit").traverse((item) => {
          if (!item.isLOD || !item.children[0].children[0].name.startsWith(`${key}:`)) return;
          if (!group || (item.parent.visible && !group.visible)) group = item.parent;
        });
        const car = { x: group.position.x, z: group.position.z, heading: group.rotation.y };
        const y = group.position.y;
        const right = [Math.cos(car.heading), -Math.sin(car.heading)];
        const ahead = [-Math.sin(car.heading), -Math.cos(car.heading)];
        const x = car.x + right[0] * side - ahead[0] * back;
        const z = car.z + right[1] * side - ahead[1] * back;
        qa.view([x, y + up, z], [car.x, y + look, car.z]);
      },
      [key, side, back, up, look],
    );
  // Transit is drawn around the player, so go there first.
  await page.evaluate(async (key) => {
    const qa = window.__lisboaQA;
    const { GLORIA } = await import("/src/transit/lisbon/index.ts");
    const at = key === "tram" ? qa.transit.trams[0] : GLORIA.points[0];
    if (key !== "ferry") await qa.teleport(at.x + 4, at.z + 4);
  }, key);
  await page.waitForTimeout(3000);
  await place();
  await page.waitForTimeout(2000);
  await place();
  await page.waitForTimeout(500);
  await place();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/ride-${key}.png` });
}
await browser.close();
