import { Scene } from "three";
import { afterEach, expect, it, vi } from "vitest";
import type { ChunkId, ChunkStreamer, GeoArea, WorldChunk } from "../../../contracts";
import { CASTLE_CENTRE, JERONIMOS_CENTRE } from "./footprint-models";
import { createLisbonLandmarkSet, prepareLandmarkChunk } from "./registry";
import * as sculpts from "./sculpts";

afterEach(() => vi.restoreAllMocks());

const square = (id: string, x: number, z: number, r: number, tags: Record<string, string>) =>
  ({
    id,
    tags,
    footprint: {
      outer: [
        { x: x - r, z: z - r },
        { x: x + r, z: z - r },
        { x: x + r, z: z + r },
        { x: x - r, z: z + r },
      ],
      holes: [],
    },
  }) as GeoArea;

function city(tiles: Record<ChunkId, GeoArea[]>) {
  vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(undefined);
  vi.spyOn(sculpts, "readySculpts").mockReturnValue(undefined);
  const loaded = new Map<ChunkId, WorldChunk>();
  const add = (id: ChunkId, buildings: GeoArea[] = []) =>
    loaded.set(id, prepareLandmarkChunk({ id, buildings, roads: [] } as unknown as WorldChunk));
  for (const [id, buildings] of Object.entries(tiles)) add(id as ChunkId, buildings);
  const height = (x: number, z: number) =>
    loaded.has(`${Math.floor(x / 250)},${Math.floor(z / 250)}`) ? 90 : undefined;
  const streamer = { loaded, getHeightAt: height } as unknown as ChunkStreamer;
  return { add, loaded, landmarks: createLisbonLandmarkSet(new Scene(), streamer, streamer) };
}

it("shows the castle once the three tiles its walls are mapped on have loaded", () => {
  const wall = square("way/1", CASTLE_CENTRE.x - 30, CASTLE_CENTRE.z, 6, { wall: "castle_wall" });
  const { landmarks } = city({ "0,-3": [wall], "0,-4": [], "1,-3": [] });
  landmarks.refresh(CASTLE_CENTRE);
  expect(landmarks.loaded).toContain("castelo");
  landmarks.dispose();
});

it("shows Jerónimos once the two tiles it is mapped on have loaded", () => {
  const church = square("relation/11318402", -5975, 1080, 20, { building: "church" });
  const { landmarks } = city({ "-25,4": [], "-24,4": [church] });
  landmarks.refresh(JERONIMOS_CENTRE);
  expect(landmarks.loaded).toContain("jeronimos");
  landmarks.dispose();
});

it("offers the castle door again when its tile streams back in", () => {
  const wall = square("way/1", CASTLE_CENTRE.x - 30, CASTLE_CENTRE.z, 6, { wall: "castle_wall" });
  const { add, loaded, landmarks } = city({ "0,-3": [wall], "0,-4": [], "1,-3": [] });
  landmarks.refresh(CASTLE_CENTRE);
  const doors = () => landmarks.interiorAnchors().map(({ id }) => id);
  loaded.delete("1,-3");
  expect(doors()).toEqual([]);
  add("1,-3");
  expect(doors()).toEqual(["castelo"]);
  landmarks.dispose();
});

it("knows the inside of a hollow plinth from the ground beside it", () => {
  const { landmarks } = city({ "-2,-4": [] });
  const obelisk = { x: -451.3, z: -903.9 };
  landmarks.refresh(obelisk);
  const solid = (dx: number, y = 91) =>
    landmarks.encloses({ x: obelisk.x + dx, y, z: obelisk.z + 0.1 });
  expect([solid(0.2), solid(-2.7), solid(3.9)]).toEqual([true, true, true]);
  expect([solid(-6), solid(6), solid(0.2, 130)]).toEqual([false, false, false]);
  landmarks.dispose();
});
