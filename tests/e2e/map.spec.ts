import { expect, test } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";

/**
 * Map check, gated on W13 UI integration.
 *
 * The Phase 0 scaffold has no UI map, GPS route or minimap. Until W13 exposes
 * one of the documented markers this test skips with the exact expectation
 * instead of failing the QA suite. See tests/e2e/README.md for the requested
 * interface; W15 never edits src/ui or the entry point.
 */
test("renders the OSM-derived map and a road route once W13 is integrated", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await bootGame(page);

  const ready = await page
    .waitForFunction(
      () => {
        const game = document.querySelector("#game");
        if (game?.getAttribute("data-map") === "ready") return true;
        return window.__lisboaQA?.map?.ready === true;
      },
      undefined,
      { timeout: 5000, polling: 100 },
    )
    .then(() => true)
    .catch(() => false);

  test.skip(
    !ready,
    "Pending W13 integration: expected #game[data-map=ready] or window.__lisboaQA.map.ready (see tests/e2e/README.md).",
  );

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
      hasMinimap: Boolean(document.querySelector("#minimap, [data-role=minimap]")),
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

  if (mapState.hasMinimap) {
    const minimap = page.locator("#minimap, [data-role=minimap]").first();
    await expect(minimap).toBeVisible();
    const shot = await minimap.screenshot();
    expect(shot.byteLength).toBeGreaterThan(1000);
    await test.info().attach("minimap.png", { body: shot, contentType: "image/png" });
  }

  const full = await page.screenshot({ fullPage: false });
  await test.info().attach("map.png", { body: full, contentType: "image/png" });
  expect(errors, errors.join("\n")).toEqual([]);
});
