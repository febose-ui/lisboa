import { describe, expect, it } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three";
import {
  bicaCarYaw,
  bicaTrackGeometry,
  pavingHeight,
  pavingNear,
  RAIL_TOP,
} from "./lisbon-bica-car";

const slope = (x: number, z: number) => 50 - 0.16 * z + 0 * x;

describe("Bica track", () => {
  it("lays rails 0.9 m apart that follow the hill and face up", () => {
    const geometry = bicaTrackGeometry(
      [
        { x: 0, z: 0 },
        { x: 0, z: 20 },
      ],
      slope,
    )!;
    const at = geometry.getAttribute("position");
    const index = geometry.getIndex()!;
    let left = Infinity;
    let right = -Infinity;
    for (let i = 0; i < at.count; i++) {
      left = Math.min(left, at.getX(i));
      right = Math.max(right, at.getX(i));
      const above = at.getY(i) - slope(at.getX(i), at.getZ(i));
      expect(above).toBeGreaterThan(0);
      expect(above).toBeLessThanOrEqual(RAIL_TOP + 1e-4);
    }
    expect(right - left).toBeCloseTo(0.97, 3);
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const up =
        (at.getZ(b) - at.getZ(a)) * (at.getX(c) - at.getX(a)) -
        (at.getX(b) - at.getX(a)) * (at.getZ(c) - at.getZ(a));
      expect(up).toBeGreaterThan(0);
    }
  });

  it("waits until all the ground has streamed in", () => {
    const partial = (_x: number, z: number) => (z > 10 ? undefined : 1);
    expect(
      bicaTrackGeometry(
        [
          { x: 0, z: 0 },
          { x: 0, z: 20 },
        ],
        partial,
      ),
    ).toBeUndefined();
  });
});

it("keeps the downhill end of the car downhill in both directions", () => {
  // The follower's heading turns by half a circle at each terminus.
  const down = bicaCarYaw(0.4, 1);
  const up = bicaCarYaw(0.4 + Math.PI, -1);
  expect(Math.cos(up - down)).toBeCloseTo(1, 6);
});

it("rides on the paving where the street stands above the terrain", () => {
  const scene = new Group();
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([-3, 5.3, -3, -3, 5.3, 12, 3, 5.3, -3, 3, 5.3, 12], 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const street = new Mesh(geometry);
  street.name = "road-surface";
  scene.add(street);
  const line = [
    { x: 0, z: 0 },
    { x: 0, z: 20 },
  ];
  const { meshes } = pavingNear(scene, line);
  expect(meshes).toEqual([street]);
  const height = pavingHeight(meshes, line, () => 5);
  expect(height(0.4, 6)).toBeCloseTo(5.3, 5);
  expect(height(0.4, 16)).toBe(5);
});
