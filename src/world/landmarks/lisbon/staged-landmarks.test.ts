import { Mesh, Scene, type BufferGeometry } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChunkId, ChunkStreamer, WorldChunk } from "../../../contracts";
import { streamingProgress } from "../../../game/travel-reveal";
import type { GameRuntime } from "../../../game/runtime";
import { bridgeAlignment, bridgeStages, buildBridge } from "./bridge";
import { createKitMaterials } from "./kit";
import { createLisbonLandmarkSet, type StaticColliderPart } from "./registry";
import * as sculpts from "./sculpts";

const KEY = "ponte-25-de-abril";
const { position: DECK } = bridgeAlignment().frame(1500);
const FAR = { x: DECK.x + 1200, z: DECK.z };

beforeEach(() => void vi.useFakeTimers({ toFake: ["performance"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function riverside() {
  const load = vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(undefined);
  const ready = vi.spyOn(sculpts, "readySculpts").mockReturnValue(undefined);
  const loaded = new Map<ChunkId, WorldChunk>();
  const streamer = { loaded, getHeightAt: () => 2 } as unknown as ChunkStreamer;
  const statics = new Map<string, readonly StaticColliderPart[]>();
  const landmarks = createLisbonLandmarkSet(new Scene(), streamer, streamer, {
    addStatic: (key, parts) => statics.set(key, parts),
    removeStatic: (key) => statics.delete(key),
  });
  const progress = () => streamingProgress({ streamer, landmarks } as unknown as GameRuntime);
  return { landmarks, load, ready, statics, progress };
}

it("assembles the distant bridge over several updates and only then shows and collides it", () => {
  const { landmarks, statics, ready } = riverside();
  ready.mockReturnValue(new Map());
  landmarks.update(FAR, 0);
  let updates = 1;
  while (landmarks.pendingFrames && updates < 100) {
    expect(landmarks.loaded).not.toContain(KEY);
    expect(statics.has(KEY)).toBe(false);
    landmarks.update(FAR, 0);
    updates++;
  }
  expect(updates).toBeGreaterThan(8);
  expect(updates).toBeLessThan(40);
  expect(landmarks.loaded).toContain(KEY);
  expect(statics.get(KEY)!.map(({ kind }) => kind)).toEqual(["wall", "deck"]);
  landmarks.dispose();
});

it("finishes a half-built bridge at once for somebody who lands on it", () => {
  const { landmarks, statics, ready } = riverside();
  ready.mockReturnValue(new Map());
  for (let i = 0; i < 4; i++) landmarks.update(FAR, 0);
  expect(statics.has(KEY)).toBe(false);
  landmarks.refresh(DECK);
  expect(statics.has(KEY)).toBe(true);
  expect(landmarks.pendingFrames).toBe(0);
  landmarks.dispose();
});

it("drops an unfinished bridge that is left behind and releases its sculpts", () => {
  const { landmarks, ready } = riverside();
  ready.mockReturnValue(new Map());
  for (let i = 0; i < 4; i++) landmarks.update(FAR, 0);
  expect(landmarks.pendingFrames).toBeGreaterThan(0);
  landmarks.refresh({ x: 20_000, z: 20_000 });
  expect(landmarks.pendingFrames).toBe(0);
  expect(landmarks.loaded).toHaveLength(0);
  landmarks.dispose();
  for (const abandoned of [true, false]) {
    const source = sculpts.sculptSource(new Map());
    const release = vi.spyOn(source, "dispose");
    const stages = bridgeStages(createKitMaterials(), { sculpts: source });
    for (let i = 0; i < 4; i++) stages.next();
    if (abandoned) stages.return(undefined as never);
    else while (!stages.next().done);
    expect(release).toHaveBeenCalledTimes(abandoned ? 1 : 0);
  }
});

it("waits briefly for the distant sculpt instead of building a stand-in to throw away", () => {
  const { landmarks, load, progress } = riverside();
  landmarks.update(FAR, 0);
  landmarks.update(FAR, 0);
  expect(load.mock.calls.filter(([name]) => name === "bridge")).toHaveLength(1);
  expect(landmarks.pendingFrames).toBe(0);
  expect(progress().queued).toBe(landmarks.awaitingSculpts);
  expect(landmarks.awaitingSculpts).toBeGreaterThan(0);
  vi.advanceTimersByTime(1600);
  for (let i = 0; i < 60; i++) landmarks.update(FAR, 0);
  expect(landmarks.loaded).toContain(KEY);
  expect(landmarks.awaitingSculpts).toBe(0);
  landmarks.dispose();
});

it("produces the same bridge in stages as in one go", () => {
  const materials = createKitMaterials();
  const whole = buildBridge(materials);
  const stages = bridgeStages(materials);
  let stage = stages.next();
  while (!stage.done) stage = stages.next();
  const staged = stage.value;
  const same = (a: BufferGeometry, b: BufferGeometry) =>
    expect(a.getAttribute("position").array).toEqual(b.getAttribute("position").array);
  same(staged.deck, whole.deck);
  same(staged.walls, whole.walls);
  staged.group.children.forEach((child, i) =>
    same((child as Mesh).geometry, (whole.group.children[i] as Mesh).geometry),
  );
  staged.dispose();
  whole.dispose();
});
