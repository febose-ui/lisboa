import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createSculptLibrary, type TransitModel } from "./sculpted";

function box(name: string, material: string, z = 0) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 2),
    new THREE.MeshStandardMaterial({ name: material, color: "#808080" }),
  );
  mesh.name = name;
  mesh.position.z = z;
  return mesh;
}

/** The node layout tools/blender/glb/funicular.py and transit.py write. */
function model(name: TransitModel, cabins = 0) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.name = name;
  body.add(box("shell", "cream"), box("lamp", "headlight"), box("pane", "glass"));
  root.add(body, box(`${name}-far`, "cream"));
  for (let index = 0; index < cabins; index++)
    root.add(box(`${name}-cabin-${index}`, index ? "wood" : "brass", 2 - 2 * index));
  return root;
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("Blender transit models", () => {
  it("updates the LOD boundary of an existing car when the live preset changes", async () => {
    let scale = 0.68;
    const library = createSculptLibrary({ shadows: false, lodScale: () => scale }, async (id) =>
      model(id),
    );
    library.car("tram");
    await settle();
    const car = library.car("tram")!;
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 60;
    camera.updateMatrixWorld();
    car.object.update(camera);
    expect(car.object.getCurrentLevel()).toBe(1);
    scale = 1;
    car.level(0);
    car.object.update(camera);
    expect(car.object.getCurrentLevel()).toBe(0);
    library.dispose();
  });

  it("keeps the stand-in until the file arrives, then shares one bake between cars", async () => {
    const load = vi.fn(async (name: TransitModel) => model(name) as THREE.Object3D);
    const library = createSculptLibrary({ shadows: true, lodScale: () => 0.5 }, load);
    expect(library.car("tram")).toBeUndefined();
    expect(library.car("tram")).toBeUndefined();
    await settle();
    const [a, b] = [library.car("tram")!, library.car("tram")!];
    expect(load).toHaveBeenCalledTimes(1);
    expect(a.object).not.toBe(b.object);
    const parts = (car: typeof a) =>
      car.object.levels[0]!.object.children.map((child) => child as THREE.Mesh);
    expect(parts(a).map(({ name }) => name)).toEqual(["tram:painted", "tram:lamp", "tram:glass"]);
    expect(parts(a)[0]!.geometry).toBe(parts(b)[0]!.geometry);
    expect(parts(a).map(({ castShadow }) => castShadow)).toEqual([true, true, false]);
    // The simple version takes over sooner on a low preset.
    expect(a.object.levels[1]!.distance).toBe(35);
    library.dispose();
  });

  it("stands a funicular's cabins upright on the hill and never past the steepest street", async () => {
    const library = createSculptLibrary({ shadows: false }, async (name) => model(name, 3));
    library.car("lavra");
    await settle();
    const car = library.car("lavra")!;
    const cabins = car.object.levels[0]!.object.children.slice(-3);
    expect(cabins.map(({ position }) => position.z)).toEqual([2, 0, -2]);
    car.level(-0.2);
    expect(cabins.every(({ rotation }) => rotation.x === 0.2)).toBe(true);
    car.level(-0.9);
    expect(cabins[0]!.rotation.x).toBeCloseTo(0.31);
    car.level(0.1);
    expect(cabins[0]!.rotation.x).toBe(0);
    library.dispose();
  });

  it("waits before trying a failed download again", async () => {
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const load = vi.fn(async () => undefined);
    const library = createSculptLibrary({ shadows: false }, load);
    library.car("ferry");
    await settle();
    library.car("ferry");
    expect(load).toHaveBeenCalledTimes(1);
    now += 31_000;
    library.car("ferry");
    expect(load).toHaveBeenCalledTimes(2);
    clock.mockRestore();
    library.dispose();
  });
});
