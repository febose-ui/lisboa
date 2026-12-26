import { describe, expect, it, vi } from "vitest";
import { Scene, Mesh, MeshStandardMaterial, Ray, Vector3 } from "three";
import { createTrafficLod } from "./traffic-lod";
import { createVehicleVisual, setVehicleReflections } from "./visual";

describe("traffic render lifetime", () => {
  it("updates distant reflections with the fleet only until the LOD is disposed", () => {
    const scene = new Scene();
    const lod = createTrafficLod(scene);
    const van = createVehicleVisual("van");
    try {
      lod.add("van", van);
      const paint = (scene.children[0] as Mesh).material as MeshStandardMaterial;
      expect(paint.isMeshStandardMaterial).toBe(true);
      setVehicleReflections(2.4);
      expect(paint.envMapIntensity).toBe(2.4);
      lod.dispose();
      setVehicleReflections(1);
      expect(paint.envMapIntensity).toBe(2.4);
    } finally {
      setVehicleReflections(1);
      van.dispose();
    }
  });

  it.each(["hatchback", "taxi", "van", "bus"] as const)(
    "uses the original %s lenses on the shared distant shell in bad weather",
    (type) => {
      const scene = new Scene();
      const lod = createTrafficLod(scene);
      const a = createVehicleVisual(type, { driver: true });
      const b = createVehicleVisual(type, { driver: true });
      try {
        lod.add(type, a);
        lod.add(type, b);
        const [first, second] = scene.children as Mesh[];
        expect(first!.geometry).toBe(second!.geometry);
        const { geometry } = first!;
        expect(geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1, 2]);
        let count = 0;
        for (const group of geometry.groups) {
          expect(group.start).toBe(count);
          expect(group.count).toBeGreaterThan(0);
          count += group.count;
        }
        expect(count).toBe(geometry.getAttribute("position").count);
        const uv = geometry.getAttribute("uv");
        const tail = geometry.groups[2]!;
        const baked = [];
        for (let i = tail.start; i < count; i++) baked.push(uv.getX(i), uv.getY(i));
        const original: number[] = [];
        a.group.traverseVisible((o) => {
          if (!(o instanceof Mesh) || o.material !== a.lamps[1]) return;
          const source = o.geometry.getAttribute("uv");
          for (let i = 0; i < source.count; i++) original.push(source.getX(i), source.getY(i));
        });
        expect(baked.length).toBe(original.length);
        expect(baked.every((v, i) => Math.abs(v - original[i]!) < 1e-6)).toBe(true);
        lod.update(a, 100 ** 2, 0.78);
        lod.update(b, 100 ** 2, 1);
        a.setLights(0.78);
        b.setLights(1, true);
        expect(a.group.visible).toBe(false);
        expect(first!.visible).toBe(true);
        expect(Array.isArray(first!.material) && first!.material[1]).toBe(a.lamps[0]);
        expect(Array.isArray(first!.material) && first!.material[2]).toBe(a.lamps[1]);
        expect(Array.isArray(second!.material) && second!.material[2]).toBe(b.lamps[1]);
        expect(a.lamps[1].emissiveIntensity).toBeLessThan(b.lamps[1].emissiveIntensity);
        lod.update(a, 70 ** 2, 1);
        expect(first!.visible).toBe(true);
        lod.update(a, 60 ** 2, 1);
        expect(first!.visible).toBe(false);
        lod.update(a, 70 ** 2, 1);
        expect(first!.visible).toBe(false);
        lod.update(a, 100 ** 2, 0);
        expect(Array.isArray(first!.material)).toBe(false);
        lod.update(a, 100 ** 2, 1, true);
        expect(a.group.visible).toBe(true);
        expect(first!.visible).toBe(false);
        lod.remove(b);
        expect(b.group.visible).toBe(true);
      } finally {
        lod.dispose();
        a.dispose();
        b.dispose();
      }
    },
  );

  it("does not relight a shattered lens when the car recedes", () => {
    const scene = new Scene(),
      lod = createTrafficLod(scene);
    const car = createVehicleVisual("hatchback", { appearanceId: "a" });
    try {
      lod.add("hatchback", car);
      lod.update(car, 100 ** 2, 1);
      expect(car.group.visible).toBe(false);
      const hit = car.strike(new Ray(new Vector3(-0.55, -0.02, -6), new Vector3(0, 0, 1)), 60);
      expect(car.bulletHit(hit!)).toBe("lamp");
      lod.update(car, 100 ** 2, 1);
      expect(car.group.visible).toBe(true);
      expect(scene.children[0]!.visible).toBe(false);
    } finally {
      lod.dispose();
      car.dispose();
    }
  });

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
