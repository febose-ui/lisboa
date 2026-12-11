import { chromium } from "@playwright/test";

import localPreview from "../tools/local-preview.json" with { type: "json" };

const origin =
  process.env.LISBOA_SMOKE_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.setDefaultTimeout(75_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const game = page.locator("#game");
  const enterScene = async (spot) => {
    await page.goto(`${origin}/?world=lisbon&spot=${spot}`);
    await page.waitForFunction(() => Number(document.querySelector("#game")?.dataset.frame) >= 5);
  };

  await enterScene("alfragide");
  if (
    Number(await game.getAttribute("data-road-turn-rules")) < 1000 ||
    Number(await game.getAttribute("data-road-signals")) < 1
  ) {
    throw new Error("The real turn rules or mapped signal locations did not load.");
  }
  if (
    await page.evaluate(() =>
      performance.getEntriesByType("resource").some(({ name }) => name.includes("road-graph.json")),
    )
  ) {
    throw new Error("The city downloaded the full road graph before opening the map.");
  }
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.waitForFunction(() => {
    const state = document.querySelector("#game")?.dataset;
    return state?.map === "ready" && Number(state.routeA5) > 2_400;
  });
  const route = JSON.parse(await game.getAttribute("data-route"));
  const motorway = Number(await game.getAttribute("data-route-a5"));
  if (Math.abs(route.distanceM - 8_861.5) > 25)
    throw new Error(`Unexpected Alfragide–Rossio route ${route.distanceM} m`);
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelector(".lisboa-live-map")?.dataset.map === "closed",
  );
  console.log(`Alfragide–Rossio GPS ${route.distanceM} m, ${motorway} m along the A5.`);

  await enterScene("a5-bridge");
  const centreLineVisible = await page.evaluate(async () => {
    const size = 320;
    const bounds = { minX: -5530, maxX: -5350, minZ: -1780, maxZ: -1650 };
    const png = window.__lisboaQA.captureRoadSurface(bounds, size);
    const image = new Image();
    image.src = png;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return [
      [-5464.617, -1698.088],
      [-5447.359, -1706.192],
      [-5430.101, -1714.296],
    ].every(([x, z]) => {
      const column = Math.floor(((x - bounds.minX) / (bounds.maxX - bounds.minX)) * size);
      const row = Math.floor(((z - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * size);
      return context.getImageData(column, row, 1, 1).data[0] > 240;
    });
  });
  if (!centreLineVisible)
    throw new Error("The streamed road surface misses the mapped A5 overpass centreline.");
  await page.keyboard.press("KeyE");
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "vehicle");
  await page.keyboard.down("KeyW");
  await page.waitForFunction(
    () => Number(document.querySelector("#game")?.dataset.wheelsOnDeck) === 4,
  );
  await page.waitForFunction(() => {
    const state = document.querySelector("#game")?.dataset;
    const [x, z] = state?.position?.split(",").map(Number) ?? [];
    return (
      x > -5416 &&
      Math.abs(z - (-1692.987 - (x + 5475.479) * 0.4696)) < 6 &&
      Number(state?.wheelsOnDeck) === 0
    );
  });
  await page.keyboard.up("KeyW");
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    "Crossed the mapped A5 overpass and both approaches with Rapier wheel contacts and zero page errors.",
  );
} finally {
  await browser.close();
}
