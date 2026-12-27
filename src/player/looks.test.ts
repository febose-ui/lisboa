import { SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import cast from "../art/cast.json";
import { castMember } from "./looks";
import { createPlayerRig } from "./rig";

describe.each(["amelia", "ines"] as const)("%s", (id) => {
  const { look, stature } = castMember(id, cast);
  const rig = createPlayerRig(look, stature);
  const mesh = rig.group.children.find((child) => child instanceof SkinnedMesh)!;
  const geometry = mesh.geometry;

  it("costs no more than Rui and shares his skeleton and materials", () => {
    const rui = createPlayerRig();
    const his = rui.group.children.find((child) => child instanceof SkinnedMesh)!;
    const triangles = geometry.index!.count / 3;
    expect(triangles).toBeLessThan(20_000);
    expect(geometry.groups.length).toBeLessThanOrEqual(his.geometry.groups.length);
    expect(mesh.skeleton.bones).toHaveLength(his.skeleton.bones.length);
    expect(Object.keys(rig.parts)).toEqual(Object.keys(rui.parts));
    rui.dispose();
  });

  it("stands on the ground at a height of their own", () => {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(min.y * stature).toBeGreaterThan(-0.02);
    expect(min.y * stature).toBeLessThan(0.02);
    expect(rig.height).toBeCloseTo(1.8 * stature);
    expect(max.y * stature).toBeGreaterThan(1.6);
    expect(max.y * stature).toBeLessThan(1.84);
  });

  it("hangs every vertex, skirt and shawl included, on whole bone weights", () => {
    const weights = geometry.getAttribute("skinWeight");
    const joints = geometry.getAttribute("skinIndex");
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < weights.count; i++) {
      const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      expect(sum).toBeCloseTo(1, 4);
      expect(Math.max(joints.getX(i), joints.getY(i), joints.getZ(i), joints.getW(i))).toBeLessThan(
        mesh.skeleton.bones.length,
      );
      expect(Number.isFinite(positions.getX(i) + positions.getY(i) + positions.getZ(i))).toBe(true);
    }
  });
});
