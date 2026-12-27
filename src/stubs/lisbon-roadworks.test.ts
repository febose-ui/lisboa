import { afterEach, expect, it, vi } from "vitest";
import { flatGrid, makeChunk, makeRoad } from "../world/terrain/test-helpers";
import { createTerrainSampler, encodeRoadworks, parseRoadworks } from "../world/terrain";
import { buildRoadMeshes } from "../world/roads";
import type { ChunkId } from "../contracts";
import { gradeChunk, loadRoadworks } from "./lisbon-roadworks";

const bounds = { minX: 0, minZ: 0, maxX: 40, maxZ: 40 };
const street = makeRoad("way/7#0", [
  { x: 5, z: 20, y: 10 },
  { x: 35, z: 20, y: 10 },
]);

it("grades a tile once, and leaves it alone without the file", async () => {
  const chunk = makeChunk("0,0", flatGrid(bounds, 9, 9, 10), { roads: [street] });
  const works = await parseRoadworks(
    encodeRoadworks([{ id: "0,0", changes: new Int16Array(81).fill(50), decks: [] }]),
  );
  expect(gradeChunk(chunk, undefined)).toBe(chunk);
  const graded = gradeChunk(chunk, works);
  expect(graded.terrain.heightmap.samples[0]).toBeCloseTo(10.5);
  expect(graded.roads[0]!.points[0]!.y).toBeCloseTo(10.5);
  expect(gradeChunk(graded, works)).toBe(graded);
});

it("draws and collides with a street the ground is too coarse to carry", async () => {
  const chunk = makeChunk("0,0", flatGrid(bounds, 9, 9, 10), { roads: [street] });
  const works = await parseRoadworks(
    encodeRoadworks([
      { id: "0,0", changes: new Int16Array(81), decks: [{ road: 0, from: 11, to: 12 }] },
    ]),
  );
  const graded = gradeChunk(chunk, works);
  const terrain = createTerrainSampler(new Map([[graded.id, graded]]));
  const roads = buildRoadMeshes(graded, { terrain } as never);
  roads.elevatedDriveSurface!.computeBoundingBox();
  const { min, max } = roads.elevatedDriveSurface!.boundingBox!;
  expect(min.y).toBeCloseTo(11, 0);
  expect(max.y).toBeCloseTo(12, 0);
});

afterEach(() => vi.unstubAllGlobals());

const manifest = new URL("http://localhost/lisbon/manifest.json");
const packed = (id: ChunkId, change: number) =>
  encodeRoadworks([{ id, changes: new Int16Array(81).fill(change), decks: [] }]);

function serve(files: Record<string, BodyInit | undefined>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    const name = url.pathname.replace("/lisbon/", "");
    asked.push(name);
    const body = files[name];
    return body === undefined
      ? new Response("<!doctype html>", { headers: { "content-type": "text/html" } })
      : new Response(body);
  });
  return asked;
}

it("fetches only the regions its tiles need, once each", async () => {
  const asked = serve({
    "roadworks/index.json": JSON.stringify({ version: 1, side: 8, regions: ["-1,0", "0,0"] }),
    "roadworks/-1,0.bin": packed("-8,7", 20) as Uint8Array<ArrayBuffer>,
    "roadworks/0,0.bin": packed("0,0", 50) as Uint8Array<ArrayBuffer>,
  });
  const source = (await loadRoadworks(manifest))!;
  const [west, again] = await Promise.all([source.around("-8,7"), source.around("-1,0")]);
  expect(west!.tile("-8,7")!.changes[0]).toBe(20);
  expect(again).toBe(west);
  expect(await source.around("8,0")).toBeUndefined();
  expect(asked).toEqual(["roadworks/index.json", "roadworks/-1,0.bin"]);
});

it("asks again for a region that failed to arrive", async () => {
  const files: Record<string, BodyInit | undefined> = {
    "roadworks/index.json": JSON.stringify({ version: 1, side: 8, regions: ["0,0"] }),
  };
  serve(files);
  const source = (await loadRoadworks(manifest))!;
  await expect(source.around("0,0")).rejects.toThrow("region 0,0");
  files["roadworks/0,0.bin"] = packed("0,0", 50) as Uint8Array<ArrayBuffer>;
  expect((await source.around("0,0"))!.tile("0,0")!.changes[0]).toBe(50);
});

it("reads the single file of an older city pack", async () => {
  serve({ "roadworks.bin": packed("0,0", 50) as Uint8Array<ArrayBuffer> });
  const source = (await loadRoadworks(manifest))!;
  expect((await source.around("0,0"))!.tile("0,0")!.changes[0]).toBe(50);
});
