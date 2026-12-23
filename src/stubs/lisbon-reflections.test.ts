import { Mesh, MeshStandardMaterial, Object3D, Scene, Texture, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";
import { carProbe, skyGradientPixels } from "./lisbon-reflections";

describe("player car reflection probe", () => {
  it("borrows the player's materials without changing shared glass on other cars", () => {
    const sky = new Texture();
    const original = new MeshStandardMaterial({ envMap: sky });
    const player = new Object3D();
    const playerMesh = new Mesh(undefined, original);
    player.add(playerMesh);
    const other = new Mesh(undefined, original);
    const renderer = { coordinateSystem: 2000 } as WebGLRenderer;
    const probe = carProbe(renderer, new Scene(), player);
    expect(playerMesh.material).not.toBe(original);
    expect((playerMesh.material as MeshStandardMaterial).envMap).not.toBe(sky);
    expect(original.envMap).toBe(sky);
    expect(other.material).toBe(original);
    probe.follow(other);
    expect(playerMesh.material).toBe(original);
    expect(other.material).not.toBe(original);
    expect(original.envMap).toBe(sky);
  });

  it("keeps the sky gradient finite and lit on a single-row texture", () => {
    const pixels = skyGradientPixels(8, 1);
    expect(pixels).toHaveLength(32);
    for (let index = 0; index < pixels.length; index += 4) {
      expect(pixels[index]).toBeGreaterThan(0);
      expect(pixels[index + 1]).toBeGreaterThan(0);
      expect(pixels[index + 2]).toBeGreaterThan(0);
      expect(pixels[index + 3]).toBe(255);
    }
  });
});
