import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { TerrainSampler } from "../../contracts";
import {
  buildPracaFurniture,
  disposePracaFurniture,
  pracaFurnitureLayout,
  type PropPlacement,
} from "./furniture";

const SURFACE = 7.5;

function sampler(): TerrainSampler {
  return { getHeightAt: () => SURFACE, raycastGround: () => undefined };
}

function matrixY(mesh: THREE.InstancedMesh, index = 0): number {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  const position = new THREE.Vector3();
  position.setFromMatrixPosition(matrix);
  return position.y;
}

describe("Praça furniture", () => {
  const lamps: PropPlacement[] = [
    { x: 10, z: 20 },
    { x: -10, z: 20, heading: Math.PI },
    { x: 0, z: -20, scale: 1.2 },
  ];

  it("instances lamps, benches, bins and kiosks at surveyed heights", () => {
    const built = buildPracaFurniture(
      {
        lamps,
        benches: [{ x: 4, z: 4, heading: Math.PI / 2 }],
        bins: [{ x: 6, z: 6 }],
        bollards: [{ x: 8, z: 8 }],
        kiosks: [{ x: -8, z: -8 }],
      },
      { sampler: sampler() },
    );
    expect(built.stats.lamps).toBe(3);
    expect(built.stats.benches).toBe(1);
    expect(built.stats.drawCalls).toBe(7);
    expect(built.stats.triangles).toBeGreaterThan(1000);
    expect(built.group.children).toHaveLength(7);
    const lampMesh = built.group.children.find((child) => child.name === "furniture:lamps") as
      THREE.InstancedMesh | undefined;
    expect(lampMesh?.count).toBe(3);
    expect(matrixY(lampMesh as THREE.InstancedMesh)).toBe(SURFACE);
    const bollard = built.group.children.find(
      (child) => child.name === "furniture:bollards",
    ) as THREE.InstancedMesh;
    expect(matrixY(bollard)).toBe(SURFACE);
    disposePracaFurniture(built);
  });

  it("releases the per-instance buffers as well as shared geometry on unload", () => {
    const built = buildPracaFurniture({ lamps, benches: [{ x: 2, z: 1 }] });
    const released: string[] = [];
    built.group.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) {
        child.addEventListener("dispose", () => released.push(child.name));
      }
    });
    disposePracaFurniture(built);
    expect(released.length).toBeGreaterThan(0);
    expect(released).toEqual(built.group.children.map((mesh) => mesh.name));
  });

  it("drives the lamp glow within 0..1 for a day/night controller", () => {
    const built = buildPracaFurniture({ lamps }, { sampler: sampler() });
    built.setLampGlow(0.8);
    expect(built.lampMaterial.emissiveIntensity).toBeCloseTo(0.8, 6);
    built.setLampGlow(4);
    expect(built.lampMaterial.emissiveIntensity).toBe(1);
    built.setLampGlow(-1);
    expect(built.lampMaterial.emissiveIntensity).toBe(0);
    disposePracaFurniture(built);
  });

  it("handles an empty layout", () => {
    const built = buildPracaFurniture({});
    expect(built.stats.drawCalls).toBe(0);
    expect(built.group.children).toHaveLength(0);
    expect(built.stats.triangles).toBe(0);
    disposePracaFurniture(built);
  });

  it("lays out a full Praça without placing anything on the arch", () => {
    const layout = pracaFurnitureLayout({
      centre: { x: -24.15, z: -9.15 },
      width: 138.7,
      depth: 150.3,
      arch: { centre: { x: -28.125, z: -91.699 }, yaw: 0.282 },
    });
    expect(layout.lamps.length).toBeGreaterThan(12);
    expect(layout.benches.length).toBeGreaterThan(4);
    expect(layout.bins.length).toBeGreaterThan(2);
    expect(layout.kiosks).toHaveLength(2);
    expect(layout.bollards.length).toBeGreaterThan(8);
    const built = buildPracaFurniture(layout, { sampler: sampler() });
    expect(built.stats.drawCalls).toBe(7);
    expect(built.stats.triangles).toBeGreaterThan(10_000);
    disposePracaFurniture(built);
  });

  it("disposes every geometry", () => {
    const built = buildPracaFurniture({ lamps, benches: [{ x: 1, z: 1 }] }, { sampler: sampler() });
    let disposed = 0;
    built.group.traverse((object) => {
      if (object instanceof THREE.Mesh)
        object.geometry.addEventListener("dispose", () => (disposed += 1));
    });
    disposePracaFurniture(built);
    expect(disposed).toBe(3);
  });
});
