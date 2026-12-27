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

it("draws the medium arch before fetching its carving and upgrades only the live near mesh", async () => {
  const scene = new Scene();
  const id = chunkIdAt(surveyDefinition(ARCO_DA_RUA_AUGUSTA).centre);
  const tile = { id, lod: 0, landuse: [], buildings: [], roads: [] } as unknown as WorldChunk;
  const terrain = createAnalyticTerrain(() => 4);
  const streamer = { loaded: new Map([[id, tile]]) } as unknown as ChunkStreamer;
  const details = createLisbonDetails(scene, terrain, streamer, false, false, () => 1);
  const medium = new BoxGeometry();
  const far = new BoxGeometry();
  const near = new BoxGeometry();
  const levels = new Map([
    ["arch-1", medium],
    ["arch-2", far],
  ]);
  vi.spyOn(sculpts, "readySculpts").mockImplementation((name) =>
    name === "arch" ? levels : undefined,
  );
  const load = vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(new Map([["arch", near]]));
  const attach = () => {
    const [group] = details.attach(tile);
    const lod = group!.getObjectByName("arco:sculpt") as LOD;
    return lod.levels.map(({ object }) => object as Mesh);
  };
  const first = attach();
  expect(first.map((mesh) => mesh.geometry)).toEqual([medium, medium, far]);
  expect(load).not.toHaveBeenCalled();
  const draw = (mesh: Mesh) =>
    mesh.onAfterRender(...([] as unknown as Parameters<Mesh["onAfterRender"]>));
  draw(first[2]!);
  draw(first[1]!);
  expect(load).toHaveBeenCalledExactlyOnceWith("arch-near");
  details.detach(id);
  const second = attach();
  await Promise.resolve();
  expect(first[0]!.geometry).toBe(medium);
  draw(second[0]!);
  await Promise.resolve();
  expect(second[0]!.geometry).toBe(near);
  expect((second[0]!.children[0] as Mesh).geometry).toBe(medium);
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 500);
  details.update(1);
  expect(second[0]!.children).toHaveLength(0);
  expect(second[1]!.geometry).toBe(medium);
  expect(second[2]!.geometry).toBe(far);
  details.dispose();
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
