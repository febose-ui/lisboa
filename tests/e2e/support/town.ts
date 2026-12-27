import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import { CONTRACT_VERSION } from "../../../src/contracts";
import { frames } from "./city";

/**
 * A small made-up street grid built with the real chunk tools and served in
 * place of `public/lisbon`, so interface specs run the whole game shell without
 * the city pack. It says nothing about the real city.
 */
const root = fileURLToPath(new URL("../../..", import.meta.url));
const pack = join(root, "test-results", "town", String(process.pid));
const bounds = { minX: -1000, minZ: -1000, maxX: 1000, maxZ: 500 };

const ring = (minX: number, minZ: number, maxX: number, maxZ: number) => ({
  outer: [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
    { x: minX, z: minZ },
  ],
  holes: [],
});

function range(from: number, to: number, step: number) {
  return Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
}

function town() {
  const xs = range(-960, 960, 80);
  const zs = range(-960, 120, 80);
  const node = (x: number, z: number) => `node/${(x + 2000) * 10000 + z + 2000}`;
  const road = (points: { x: number; z: number }[], main: string, name: string, id: number) => ({
    id: `way/${id}`,
    tags: { name, highway: id % 4 === 1 ? main : "residential" },
    nodeIds: points.map(({ x, z }) => node(x, z)),
    points,
    class: id % 4 === 1 ? main : "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
  });
  const square = (x: number, z: number) => Math.abs(x + 40) < 130 && z > -140;
  return {
    contractVersion: CONTRACT_VERSION,
    bounds,
    sources: [
      {
        name: "OpenStreetMap",
        url: "https://www.openstreetmap.org/copyright",
        license: "ODbL-1.0",
        attribution: "© OpenStreetMap contributors",
        version: "test",
      },
      {
        name: "Copernicus DEM GLO-30",
        url: "https://dataspace.copernicus.eu/",
        license: "Copernicus",
        attribution: "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH",
        version: "test",
      },
    ],
    roads: [
      ...zs.map((z, i) =>
        road(
          xs.map((x) => ({ x, z })),
          "primary",
          `Rua ${i + 1}`,
          i + 1,
        ),
      ),
      ...xs.map((x, i) =>
        road(
          zs.map((z) => ({ x, z })),
          "secondary",
          `Travessa ${i + 1}`,
          i + 101,
        ),
      ),
    ],
    buildings: xs.slice(0, -1).flatMap((x) =>
      zs
        .slice(0, -1)
        .filter((z) => !square(x, z))
        .map((z) => ({
          id: `way/${(x + 2000) * 10000 + z + 2000}`,
          tags: { building: "yes", "building:levels": "3" },
          footprint: ring(x + 14, z + 14, x + 66, z + 66),
        })),
    ),
    landuse: [],
    water: [{ id: "way/99", tags: { natural: "water" }, footprint: ring(-1000, 180, 1000, 500) }],
    pois: [],
    rail: [],
    heightmap: {
      bounds,
      columns: 61,
      rows: 61,
      samples: range(0, 60, 1).flatMap((row) => {
        const z = bounds.minZ + (row / 60) * 1500;
        return range(0, 60, 1).map(() => (z > 170 ? -3 : 4 + Math.max(0, -z - 200) * 0.02));
      }),
    },
  };
}

let built = false;
function build() {
  if (built) return;
  built = true;
  mkdirSync(pack, { recursive: true });
  const source = join(pack, "town.json");
  writeFileSync(source, JSON.stringify(town()));
  const run = (...args: string[]) => execFileSync(process.execPath, args, { cwd: root });
  run("tools/chunks/run.mjs", "--input", source, "--output", pack, "--json");
  run("scripts/compress-lisbon-map.mjs", join(pack, "road-graph.json"), source);
}

export async function serveTown(page: Page) {
  build();
  await page.context().route(/^https?:\/\/[^/]+\/lisbon\//, (route) => {
    const path = join(pack, new URL(route.request().url()).pathname.replace("/lisbon/", ""));
    if (!existsSync(path)) return route.fulfill({ status: 404 });
    const json = extname(path) === ".json";
    return route.fulfill({
      body: readFileSync(path),
      contentType: json ? "application/json" : "application/octet-stream",
    });
  });
}

/** Console and page errors, without the 404s for city extras the town leaves out. */
export function watchTownErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("404")) errors.push(message.text());
  });
  return errors;
}

/** Boots the player's game, without the QA switches, and stops at the title screen. */
export async function openTitle(page: Page) {
  await serveTown(page);
  await page.goto("/?gfx=low&traffic=0");
  await expect(page.locator("#game")).toHaveAttribute("data-screen", "title", { timeout: 90_000 });
}

export async function startGame(page: Page, lessons = false) {
  if (!lessons) await page.evaluate(() => localStorage.setItem("lisboa:first-drive", "1"));
  await page.locator('[data-view="title"] [data-action="new"]').click();
  await expect(page.locator(".game-menu")).toBeHidden();
  await frames(page);
}

/** Leaves the opening mission, which belongs to Rui, so characters can switch. */
export async function freeRoam(page: Page) {
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="missions"]').click();
  await page.locator("#mission-abandon").click();
  await page.keyboard.press("Escape");
  await page.locator('[data-view="pause"] [data-action="resume"]').click();
  await frames(page);
}
