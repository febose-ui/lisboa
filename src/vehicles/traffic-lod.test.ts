import { describe, expect, it, vi } from "vitest";
import { Scene, Mesh, MeshStandardMaterial } from "three";
import { createTrafficLod } from "./traffic-lod";
import { createVehicleVisual, setVehicleReflections } from "./visual";

describe("traffic render lifetime", () => {
  it("shares one body per type and restores the rig at night or on handover", () => {
    const scene = new Scene(),
      lod = createTrafficLod(scene);
    const a = createVehicleVisual("taxi"),
      b = createVehicleVisual("taxi");
    lod.add("taxi", a);
    lod.add("taxi", b);
    const [proxy, other] = scene.children as Mesh[];
    expect(proxy!.geometry).toBe(other!.geometry);
    expect(proxy!.geometry.boundingSphere!.radius).toBeGreaterThan(1.5);
    a.group.position.set(1, 2, 3);
    lod.update(a, 60 ** 2, 0);
    expect(a.group.visible).toBe(false);
    expect(proxy!.visible).toBe(true);
    expect(proxy!.position).toEqual(a.group.position);
    lod.update(a, 52 ** 2, 0);
    expect(proxy!.visible).toBe(true);
    lod.update(a, 65 ** 2, 1);
    expect(a.group.visible).toBe(true);
    expect(proxy!.visible).toBe(false);
    lod.update(a, 60 ** 2, 0);
    lod.remove(a);
    expect(a.group.visible).toBe(true);
    expect(scene.children).toEqual([other]);
    lod.dispose();
    expect(scene.children.length).toBe(0);
    a.dispose();
    b.dispose();
  });

  it("retires even unused reflective paints when a scooter despawns", () => {
    const spy = vi.spyOn(MeshStandardMaterial.prototype, "dispose");
    try {
      const scooter = createVehicleVisual("motorbike");
      scooter.dispose();
      const materials = spy.mock.contexts.filter(
        (m): m is MeshStandardMaterial =>
          m instanceof MeshStandardMaterial && m.userData.envScale !== undefined,
      );
      expect(materials.length).toBeGreaterThanOrEqual(4);
      const old = materials.map((m) => m.envMapIntensity);
      setVehicleReflections(0.13);
      expect(materials.map((m) => m.envMapIntensity)).toEqual(old);
    } finally {
      spy.mockRestore();
      setVehicleReflections(1);
    }
  });
});
