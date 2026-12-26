import { BoxGeometry, LOD, Mesh, Scene, type Material } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { chunkIdAt, type ChunkStreamer, type WorldChunk } from "../contracts";
import { createAnalyticTerrain } from "../player";
import { ARCO_DA_RUA_AUGUSTA, surveyDefinition } from "../world/landmarks";
import * as sculpts from "../world/landmarks/lisbon/sculpts";
import { createLisbonDetails } from "./lisbon-landmarks";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("preserves the exact arch passage while skipping hidden carving on a warm tile swap", async () => {
  const scene = new Scene();
  const id = chunkIdAt(surveyDefinition(ARCO_DA_RUA_AUGUSTA).centre);
  const tile = { id, lod: 0, landuse: [], buildings: [], roads: [] } as unknown as WorldChunk;
  const terrain = createAnalyticTerrain(() => 4);
  const streamer = { loaded: new Map([[id, tile]]) } as unknown as ChunkStreamer;
  const details = createLisbonDetails(scene, terrain, streamer, false, false, () => 0.7);
  const parts = new Map(["arch", "arch-1", "arch-2"].map((key) => [key, new BoxGeometry()]));
  const release = vi.spyOn(parts.get("arch")!, "dispose");
  const cache = vi.spyOn(sculpts, "readySculpts").mockReturnValue(undefined);
  vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(parts);
  const [cold] = details.attach(tile);
  const mass = cold!.getObjectByName("arco:mass") as Mesh;
  expect(cold!.getObjectByName("arco:carved")!.visible).toBe(true);
  await Promise.resolve();
  expect(mass.visible).toBe(false);
  expect(cold!.getObjectByName("arco:sculpt")).toBeInstanceOf(LOD);
  details.detach(id);
  expect(release).toHaveBeenCalledOnce();
  cache.mockReturnValue(parts);
  const [warm] = details.attach({ ...tile, lod: 1 });
  const replacement = warm!.getObjectByName("arco:mass") as Mesh;
  expect(warm!.getObjectByName("arco:carved")).toBeUndefined();
  expect(replacement.visible).toBe(false);
  expect(replacement.matrixWorld.equals(mass.matrixWorld)).toBe(true);
  expect(replacement.geometry.getAttribute("position").array).toEqual(
    mass.geometry.getAttribute("position").array,
  );
  const lod = warm!.getObjectByName("arco:sculpt") as LOD;
  expect(lod.levels[2]!.distance).toBeCloseTo(77);
  const dispose = vi.spyOn((lod.levels[0]!.object as Mesh).material as Material, "dispose");
  details.detach(id);
  expect(release).toHaveBeenCalledTimes(2);
  expect(dispose).toHaveBeenCalledOnce();
  vi.stubGlobal("location", { search: "?models=0" });
  vi.mocked(sculpts.loadSculpts).mockResolvedValue(undefined);
  const [fallback] = details.attach(tile);
  await Promise.resolve();
  expect(fallback!.getObjectByName("arco:carved")!.visible).toBe(true);
  expect(fallback!.getObjectByName("arco:sculpt")).toBeUndefined();
  details.detach(id);
  details.dispose();
  expect(scene.children).toHaveLength(0);
});
