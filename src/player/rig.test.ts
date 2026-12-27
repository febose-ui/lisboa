import { SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { LocomotionAnimator, type AnimationSnapshot } from "./animation";
import { createPlayerRig, applyPlayerPose } from "./rig";

const rest: AnimationSnapshot = {
  speed: 0,
  sprinting: false,
  grounded: true,
  verticalSpeed: 0,
  sliding: false,
  climbing: false,
  landed: false,
};

describe("player rig", () => {
  it("builds one skinned mesh with continuous elbow and knee weights", () => {
    const rig = createPlayerRig();
    expect(rig.height).toBe(1.8);
    const meshes = rig.group.children.filter((child) => child instanceof SkinnedMesh);
    expect(meshes).toHaveLength(1);
    const weights = meshes[0]!.geometry.getAttribute("skinWeight");
    expect(
      Array.from({ length: weights.count }, (_, index) => weights.getY(index)).some(
        (weight) => weight > 0 && weight < 1,
      ),
    ).toBe(true);
    expect(rig.parts.hips.parent).toBe(rig.group);
    expect(rig.parts.leftLeg.parent).toBe(rig.parts.hips);
    rig.dispose();
  });

  it("leans into a sprint and holds the support ankle in world space", () => {
    const rig = createPlayerRig();
    const animator = new LocomotionAnimator();
    for (let i = 0; i < 60; i++) animator.update(1 / 60, { ...rest, speed: 6.2, sprinting: true });
    const ankle = new Vector3();
    const head = new Vector3();
    for (const phase of [0, 0.08, 0.16, 0.24, 0.31]) {
      rig.group.position.z = -phase * 2.35;
      applyPlayerPose(rig, { ...animator.state, phase });
      rig.parts.leftFoot.getWorldPosition(ankle);
      rig.parts.head.getWorldPosition(head);
      expect(ankle.y).toBeCloseTo(0.07, 5);
      expect(ankle.z).toBeCloseTo(-0.16 * 2.35, 5);
      expect(head.z).toBeLessThan(rig.group.position.z);
    }
    rig.dispose();
  });

  it("drives limbs from the animation state and blends without NaN", () => {
    const rig = createPlayerRig();
    const animator = new LocomotionAnimator();
    for (let frame = 0; frame < 10; frame++) animator.update(1 / 60, rest);
    applyPlayerPose(rig, animator.state);
    const idleLeg = rig.parts.leftLeg.rotation.x;

    const walking: AnimationSnapshot = { ...rest, speed: 2.4 };
    for (let frame = 0; frame < 12; frame++) animator.update(1 / 60, walking);
    applyPlayerPose(rig, animator.state);
    expect(animator.state.clip).toBe("walk");
    expect(rig.parts.leftLeg.rotation.x).not.toBe(idleLeg);
    expect(Number.isFinite(rig.parts.leftLeg.rotation.x)).toBe(true);
    expect(Number.isFinite(rig.parts.leftArm.rotation.z)).toBe(true);
    expect(rig.parts.leftFoot.rotation.x).toBeLessThanOrEqual(2);
    rig.dispose();
  });
});
