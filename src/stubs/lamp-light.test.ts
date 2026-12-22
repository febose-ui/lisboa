import { InstancedMesh, Scene } from "three";
import { describe, expect, it } from "vitest";
import { createLampLight } from "./lamp-light";

const flat = { getHeightAt: () => 4, raycastGround: () => undefined };
const lamp = { x: 10, y: 4, z: 20, heading: 0, height: 1 };

describe("lamp light", () => {
  it("puts one pool per lamp on the ground, lit only after dark", () => {
    const scene = new Scene();
    const light = createLampLight(scene, flat);
    light.add("0,0", [lamp, { ...lamp, x: 40 }]);
    const pools = scene.children[0] as InstancedMesh;
    expect(pools.count).toBe(2);
    expect(pools.instanceMatrix.array[13]).toBeCloseTo(4.05);
    expect(pools.visible).toBe(false);
    light.setGlow(1);
    expect(pools.visible).toBe(true);
    light.setGlow(0.2);
    expect(pools.visible).toBe(false);
  });

  it("replaces and removes a tile's pools", () => {
    const scene = new Scene();
    const light = createLampLight(scene, flat);
    light.add("0,0", [lamp]);
    light.add("0,0", [lamp, lamp]);
    expect(scene.children).toHaveLength(1);
    light.remove("0,0");
    expect(scene.children).toHaveLength(0);
    light.add("0,0", []);
    expect(scene.children).toHaveLength(0);
  });
});
