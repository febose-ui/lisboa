import { expect, test } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

import { existsSync } from "node:fs";

test("local minimap, road routing, clearing and fast travel in Lisbon", async ({ page }) => {
  test.skip(
    !existsSync(new URL("../../public/lisbon/road-graph.json.gz", import.meta.url)),
    "Requires the local Lisbon build",
  );
  const errors = watchErrors(page);
  await bootGame(page, "/");
  await dismissOnboarding(page);
  const game = page.locator("#game");
  await expect(page.locator("#street-map")).toBeVisible();
  expect(
    await page.evaluate(() =>
      performance.getEntriesByType("resource").some((r) => r.name.includes("road-graph.json")),
    ),
  ).toBe(false);
  await page.locator("#street-map").click();
  await expect(page.locator(".lisboa-map-canvas")).toBeVisible({ timeout: 60000 });
  const rossio = page.getByRole("button", { name: "Rossio", exact: true });
  await rossio.click();
  await expect(page.locator(".lisboa-map-place")).toContainText("T to travel");
  await page.getByRole("button", { name: "Clear route" }).click();
  await expect(game).toHaveAttribute("data-waypoint", "");
  await rossio.click();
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

  expect(mapState.hasMinimap).toBe(true);
  const full = await page.screenshot({ fullPage: false });
  await page.keyboard.press("t");
  await expect(game).toHaveAttribute("data-travel", "-281,-697", { timeout: 30000 });
  await expect(page.locator(".location span")).toContainText("Praça Dom Pedro IV");
  await expect(game).toHaveAttribute("data-waypoint", "");
  await page.keyboard.press("e");
  await expect(game).toHaveAttribute("data-mode", "vehicle");
  if (mapState.hasMinimap) {
    const minimap = page.locator("#minimap, [data-role=minimap]").first();
    await expect(minimap).toBeVisible();
    const shot = await minimap.screenshot();
    expect(shot.byteLength).toBeGreaterThan(1000);
    await test.info().attach("minimap.png", { body: shot, contentType: "image/png" });
  }

  await test.info().attach("map.png", { body: full, contentType: "image/png" });
  expect(errors, errors.join("\n")).toEqual([]);
});
