import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { createEstuary } from "./estuary";
import { CRISTO_REI } from "./monuments";
import * as sculpts from "./sculpts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("keeps the crossing and sanctuary at their Lisbon stations in three lightweight draws", async () => {
  const file = readFileSync(new URL("../../../assets/models/estuary.glb", import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, "");
  const shapes = sculpts.bakeSculpts(scene);
  expect(shapes.size).toBe(3);
  const bounds = (name: string, budget: number) => {
    const geometry = shapes.get(`estuary-${name}`)!;
    const vertices = geometry.getAttribute("position").count;
    expect(geometry.getAttribute("color").count).toBe(vertices);
    expect((geometry.index?.count ?? vertices) / 3).toBeLessThanOrEqual(budget);
    geometry.computeBoundingBox();
    return geometry.boundingBox!;
  };
  const bridge = bounds("bridge", 4500);
  expect(bridge.min.z).toBeLessThan(-88);
  expect(bridge.max.z).toBeGreaterThan(3117);
  expect(bridge.max.y).toBeCloseTo(190, -1);
  const cristo = bounds("cristo", 2000);
  const centre = cristo.getCenter(new THREE.Vector3());
  expect(centre.x).toBeCloseTo(CRISTO_REI.x, 1);
  expect(centre.z).toBeCloseTo(CRISTO_REI.z, 1);
  expect(cristo.max.y).toBeCloseTo(221, 0);
  expect(cristo.min.y).toBeCloseTo(bounds("bluff", 200).max.y, 0);
});

function view() {
  const scene = new THREE.Scene();
  const water = new THREE.ShaderMaterial();
  const skyline = createEstuary(scene, water);
  const camera = new THREE.PerspectiveCamera(54, 1.6, 0.1, 6500);
  const state = {
    sunDirection: new THREE.Vector3(0, 1, 0),
    daylight: 1,
    cloudCover: 0,
    fog: 0,
    fogDensity: 0.00038,
  };
  function aim(x: number, z: number, targetX = -3500) {
    camera.position.set(x, 9, z);
    camera.lookAt(targetX, 75, 2000);
    camera.updateMatrixWorld();
    const projection = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
    skyline.update(camera, new THREE.Frustum().setFromProjectionMatrix(projection), state);
  }
  const matte = new THREE.MeshStandardMaterial();
  function near(name: string) {
    const model = new THREE.Mesh(new THREE.BoxGeometry(), matte);
    model.name = name;
    scene.add(model);
    return model;
  }
  const far = (name: string) =>
    scene.getObjectByName(`estuary-${name}`) as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
  return { scene, state, aim, near, far, matte, skyline, water };
}

function mockShapes() {
  return new Map(
    ["bridge", "cristo", "bluff"].map((name) => [`estuary-${name}`, new THREE.BoxGeometry()]),
  );
}

it("waits for a skyline view, handles late near models independently and releases their materials", async () => {
  const load = vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(mockShapes());
  const { scene, state, aim, near, far, matte, skyline, water } = view();
  aim(-1340, 1570, 2000);
  aim(8000, 1570);
  expect(load).not.toHaveBeenCalled();
  aim(-1340, 1570);
  await Promise.resolve();
  aim(-1340, 1570);
  expect(load).toHaveBeenCalledExactlyOnceWith("estuary");
  const bridge = far("bridge");
  const statue = far("cristo");
  expect(bridge.visible && statue.visible).toBe(true);
  expect(bridge.castShadow || statue.castShadow).toBe(false);
  const uniforms = statue.material.uniforms;
  const clear = uniforms.density!.value;
  state.fog = 0.3;
  state.daylight = 0;
  aim(-1340, 1570);
  expect(uniforms.density!.value).toBeGreaterThan(clear);
  expect(uniforms.lamps!.value).toBe(1);
  const detailed = near("ponte-25-de-abril");
  const stone = near("cristo-rei");
  expect(detailed.material).not.toBe(stone.material);
  aim(-2830, 1620);
  expect(bridge.material.uniforms.skylineMix!.value).toBeGreaterThan(0);
  expect(bridge.material.uniforms.skylineMix!.value).toBeLessThan(1);
  expect(uniforms.skylineMix!.value).toBe(1);
  for (let i = 0; i < 8; i++) aim(-2830, 1620);
  expect(detailed.visible && !bridge.visible).toBe(true);
  expect(!stone.visible && statue.visible).toBe(true);
  scene.remove(detailed);
  aim(-2830, 1620);
  expect(bridge.visible).toBe(true);
  expect(detailed.material).toBe(matte);
  const dispose = vi.spyOn(water, "dispose");
  skyline.dispose();
  expect(dispose).not.toHaveBeenCalled();
  expect(stone.material).toBe(matte);
  expect(stone.visible).toBe(true);
  expect(scene.children).toEqual([stone]);
});

it("keeps the ordinary near bridge intact when the skyline fails to download", async () => {
  const load = vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(undefined);
  const { near, aim, matte, skyline } = view();
  const detailed = near("ponte-25-de-abril");
  aim(-2000, 1570);
  await Promise.resolve();
  aim(-2000, 1570);
  expect(load).toHaveBeenCalledTimes(1);
  expect(detailed.visible).toBe(true);
  expect(detailed.material).toBe(matte);
  skyline.dispose();
});

it("holds the skyline through 4.2 and 5.2 km and fades beyond those ranges", async () => {
  vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(mockShapes());
  const { aim, far, skyline } = view();
  aim(-1340, 1570);
  await Promise.resolve();
  const bridge = far("bridge");
  const statue = far("cristo");
  aim(600, 1500);
  expect(bridge.visible && statue.visible).toBe(true);
  aim(900, 1500);
  expect(bridge.material.uniforms.skylineMix!.value).toBeGreaterThan(0);
  expect(bridge.material.uniforms.skylineMix!.value).toBeLessThan(1);
  aim(CRISTO_REI.x + 5200, CRISTO_REI.z);
  expect(bridge.visible).toBe(false);
  expect(statue.material.uniforms.skylineMix!.value).toBe(1);
  aim(CRISTO_REI.x + 5660, CRISTO_REI.z);
  expect(statue.visible || far("bluff").visible || far("channel").visible).toBe(false);
  skyline.dispose();
});
