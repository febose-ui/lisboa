import { Mesh, Scene, BoxGeometry, LOD } from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { ChunkId, ChunkStreamer, GeoArea, WorldChunk } from "../../../contracts";
import { groundLanding } from "../../../game/ground-landing";
import type { GameRuntime } from "../../../game/runtime";
import { streamingProgress } from "../../../game/travel-reveal";
import { createStreetPhysics } from "../../../stubs/lisbon-motion";
import { initRapier } from "../../../vehicles/test-support";
import { createLisbonLandmarkSet, prepareLandmarkChunk } from "./registry";
import * as sculpts from "./sculpts";

let rapier: typeof import("@dimforge/rapier3d");
beforeAll(async () => {
  rapier = (await initRapier()) as unknown as typeof rapier;
});
afterEach(() => vi.restoreAllMocks());

function site(id: string, left: number, right: number, z: number): GeoArea {
  return {
    id,
    tags: { building: "construction", "building:levels": "4" },
    footprint: {
      outer: [
        { x: left, z },
        { x: right, z },
        { x: right, z: z + 20 },
        { x: left, z: z + 20 },
      ],
      holes: [],
    },
  };
}

function district() {
  vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(undefined);
  const ready = vi.spyOn(sculpts, "readySculpts").mockReturnValue(undefined);
  const scene = new Scene();
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const contacts = createStreetPhysics(rapier, world);
  const loaded = new Map<ChunkId, WorldChunk>();
  const streamer = { loaded, getHeightAt: () => 2 } as unknown as ChunkStreamer;
  const landmarks = createLisbonLandmarkSet(scene, streamer, streamer, contacts, {
    lodScale: () => 0.7,
  });
  const runtime = {
    contacts,
    streamer,
    landmarks,
    terrain: streamer,
    play: {},
  } as unknown as GameRuntime;
  function tile(id: ChunkId, ...buildings: GeoArea[]) {
    const [minX, minZ] = id
      .split(",")
      .map(Number)
      .map((n) => n * 250) as [number, number];
    loaded.set(
      id,
      prepareLandmarkChunk({
        id,
        buildings,
        roads: [],
        bounds: { minX, minZ, maxX: minX + 250, maxZ: minZ + 250 },
      } as unknown as WorldChunk),
    );
  }
  function mesh(id: string) {
    return scene.getObjectByName(`construction:${id}:site`) as Mesh;
  }
  function close() {
    landmarks.dispose();
    const remaining = world.colliders.len();
    world.free();
    expect(remaining).toBe(0);
    expect(scene.children).toHaveLength(0);
    expect(landmarks.pendingFrames).toBe(0);
  }
  return { contacts, landmarks, runtime, ready, loaded, tile, mesh, close };
}

it("blocks arrivals and lanes immediately and finishes the nearest perimeter first, once per frame", () => {
  const { contacts, landmarks, runtime, tile, mesh, close } = district();
  try {
    tile("40,40", site("small", 10020, 10040, 10070), site("long", 10020, 10230, 10010));
    const focus = { x: 10030, z: 10030.34 };
    expect(groundLanding(runtime, focus, 0, false)?.snapped).toBe(true);
    expect(groundLanding(runtime, focus, 0, true, undefined, { x: 1, y: 0.5, z: 2 })?.snapped).toBe(
      true,
    );
    const blocked = () =>
      contacts.laneOpen(
        [
          { ...focus, y: 2, z: 10029 },
          { ...focus, y: 2, z: 10032 },
        ],
        0.8,
      );
    expect(blocked()).toBe(false);
    expect(streamingProgress(runtime)).toMatchObject({ pendingFrames: 2, queued: 2 });
    const first = mesh("long").geometry;
    const second = mesh("small").geometry;
    const release = vi.spyOn(first, "dispose");
    landmarks.update(focus, 0.5);
    expect(release).toHaveBeenCalledOnce();
    expect(mesh("long").geometry).not.toBe(first);
    expect(mesh("small").geometry).toBe(second);
    expect(landmarks.pendingFrames).toBe(1);
    landmarks.update(focus, 0);
    expect(mesh("small").geometry).not.toBe(second);
    expect(streamingProgress(runtime).queued).toBe(0);
    expect(blocked()).toBe(false);
  } finally {
    close();
  }
});

it("swaps a single crane per tick without rebuilding its site or replacing the fence", () => {
  const { contacts, landmarks, ready, tile, mesh, close } = district();
  try {
    tile("44,40", site("west", 11020, 11040, 10010), site("east", 11050, 11070, 10010));
    const focus = { x: 11020, z: 10006 };
    const add = vi.spyOn(contacts, "addStatic");
    landmarks.refresh(focus);
    landmarks.update(focus, 0);
    const geometry = mesh("west").geometry;
    const parts = new Map(["guindaste", "guindaste-far"].map((name) => [name, new BoxGeometry()]));
    ready.mockReturnValue(parts);
    const cranes = () =>
      ["west", "east"].flatMap((id) => mesh(id).parent!.children.filter((o) => o instanceof LOD));
    landmarks.update(focus, 0);
    expect(cranes()).toHaveLength(0);
    landmarks.update(focus, 0);
    expect(cranes()).toHaveLength(1);
    landmarks.update(focus, 0);
    expect(cranes()).toHaveLength(2);
    expect(cranes()[0]!.levels[1]!.distance).toBeCloseTo(154);
    expect(cranes()[0]!.levels[0]!.object.castShadow).toBe(false);
    expect(add).toHaveBeenCalledTimes(2);
    expect(mesh("west").geometry).toBe(geometry);
    const { start, count } = geometry.drawRange;
    expect(start).toBeGreaterThan(0);
    expect(start + count).toBe(geometry.getAttribute("position").count);
    landmarks.update({ x: 11190, z: 10190 }, 0);
    expect(geometry.drawRange.start).toBe(start);
    expect(geometry.drawRange.count).toBeLessThan(count);
  } finally {
    close();
  }
});

it("replaces split footprints before probing and cancels unfinished work on tile loss or travel", () => {
  const { contacts, landmarks, loaded, tile, mesh, close } = district();
  try {
    const focus = { x: 12240, z: 10006 };
    tile("48,40", site("seam", 12220, 12250, 10010));
    landmarks.refresh(focus);
    const first = vi.spyOn(mesh("seam").geometry, "dispose");
    tile("49,40", site("seam", 12250, 12280, 10010));
    landmarks.refresh(focus);
    expect(first).toHaveBeenCalledOnce();
    expect(landmarks.pendingFrames).toBe(1);
    const edge = () =>
      contacts.overlapsLandmark({ x: 12280.34, y: 2, z: 10013 }, 0, { x: 0.3, y: 0.9, z: 0.3 });
    expect(edge()).toBe(true);
    loaded.delete("49,40");
    landmarks.update(focus, 0);
    expect(edge()).toBe(false);
    expect(landmarks.pendingFrames).toBe(0);
    tile("49,40", site("seam", 12250, 12280, 10010));
    landmarks.refresh(focus);
    expect(edge()).toBe(true);
    landmarks.refresh({ x: 20000, z: 20000 });
    expect(landmarks.pendingFrames).toBe(0);
    expect(landmarks.loaded).toHaveLength(0);
    expect(edge()).toBe(false);
    landmarks.refresh(focus);
    expect(landmarks.pendingFrames).toBe(1);
  } finally {
    close();
  }
});
