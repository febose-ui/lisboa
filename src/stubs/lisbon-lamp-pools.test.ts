import { Matrix4, Quaternion, Vector3, type MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import type { TerrainSampler } from "../contracts";
import { buildLampPools, setLampPoolGlow } from "./lisbon-lamp-pools";

const sampler = (height: (x: number, z: number) => number | undefined): TerrainSampler => ({
  getHeightAt: height,
  raycastGround: () => undefined,
});

describe("lamp light pools (R7 C5)", () => {
  it("lays a pool on the ground under each lamp with ground, tilted to the slope", () => {
    // A street climbing 1 in 5 towards −z.
    const pools = buildLampPools(
      [
        { x: 0, z: 0 },
        { x: 20, z: 0 },
        { x: 999, z: 0 },
      ],
      sampler((x, z) => (x > 500 ? undefined : 10 - z * 0.2)),
    )!;
    expect(pools.count).toBe(2);
    const matrix = new Matrix4();
    pools.mesh.getMatrixAt(0, matrix);
    const position = new Vector3();
    const rotation = new Quaternion();
    matrix.decompose(position, rotation, new Vector3());
    expect(position.y).toBeCloseTo(10.06, 2);
    const up = new Vector3(0, 1, 0).applyQuaternion(rotation);
    // The ground falls towards +z, so its normal leans that way.
    expect(up.z).toBeGreaterThan(0.15);
    pools.dispose();
  });

  it("is hidden by day and fades in after dark", () => {
    const pools = buildLampPools(
      [{ x: 0, z: 0 }],
      sampler(() => 0),
    )!;
    const material = pools.mesh.material as MeshBasicMaterial;
    setLampPoolGlow(0);
    expect(material.visible).toBe(false);
    setLampPoolGlow(1);
    expect(material.visible).toBe(true);
    expect(material.opacity).toBeGreaterThan(0.3);
    pools.dispose();
    expect(
      buildLampPools(
        [{ x: 0, z: 0 }],
        sampler(() => undefined),
      ),
    ).toBeUndefined();
  });
});
