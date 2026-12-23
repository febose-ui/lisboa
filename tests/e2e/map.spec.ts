import { expect, test } from "@playwright/test";
import { openLisbonMap, watchErrors } from "./support/game";

test("renders the OSM-derived map and a road route from local Lisbon data", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await openLisbonMap(page);

  const mapState = await page.evaluate(() => {
    const game = document.querySelector("#game");
    const hook = window.__lisboaQA?.map;
    const routeAttribute = game?.getAttribute("data-route") ?? null;
    const route = routeAttribute ? JSON.parse(routeAttribute) : (hook?.route ?? null);
    return {
      attributeReady: game?.getAttribute("data-map") === "ready",
      hookReady: hook?.ready === true,
      roadCount: hook?.roadCount ?? null,
      route,
      hasMinimap: Boolean(document.querySelector(".drive-radar canvas")),
    };
  });

  expect(mapState.attributeReady || mapState.hookReady).toBe(true);
  expect(mapState.roadCount === null || mapState.roadCount > 0).toBe(true);
  expect(
    mapState.route,
    "Map is ready but exposes no route: add #game[data-route] or __lisboaQA.map.route",
  ).not.toBeNull();
  expect(mapState.route.points ?? 0).toBeGreaterThanOrEqual(2);
  expect(mapState.route.distanceM ?? 0).toBeGreaterThan(0);

  const full = await page.screenshot({ fullPage: false });
  await test.info().attach("map.png", { body: full, contentType: "image/png" });
  await page.keyboard.press("KeyM");
  await page.locator('[data-map="open"]').waitFor({ state: "hidden" });
  expect(mapState.hasMinimap).toBe(true);
  const minimap = page.locator(".drive-radar canvas").first();
  await expect(minimap).toBeVisible();
  const shot = await minimap.screenshot();
  expect(shot.byteLength).toBeGreaterThan(1000);
  await test.info().attach("minimap.png", { body: shot, contentType: "image/png" });
  expect(errors, errors.join("\n")).toEqual([]);
});
