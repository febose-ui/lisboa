import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { LocomotionAnimator } from "../player/animation";
import { applyPlayerPose, createPlayerRig } from "../player/rig";
import { firstBody, spreadDirection, strafe } from "./aim";
import { holdWeapon } from "./hold";
import { WEAPON_IDS } from "./state";

const north = { x: 0, y: 0, z: -1 };

describe("what a shot meets", () => {
  const eye = { x: 0, y: 1.4, z: 0 };
  const people = [
    { id: "far", position: { x: 0.1, y: 0, z: -20 } },
    { id: "near", position: { x: -0.1, y: 0, z: -8 } },
    { id: "aside", position: { x: 1, y: 0, z: -4 } },
    { id: "behind", position: { x: 0, y: 0, z: 5 } },
    { id: "uphill", position: { x: 0, y: 3, z: -3 } },
  ];
  it("finds the nearest person in the line of fire and nobody past a wall", () => {
    const hit = firstBody(eye, north, 90, people);
    expect(hit?.body.id).toBe("near");
    expect(hit?.distance).toBeCloseTo(7.72, 1);
    expect(firstBody(eye, north, 6, people)).toBeUndefined();
  });
  it("misses over a head", () => {
    const over = { x: 0, y: 0.1, z: -0.995 };
    expect(firstBody(eye, over, 90, people.slice(1, 2))).toBeUndefined();
  });
});

it("spreads a shot round the view without leaving its cone", () => {
  const view = new Vector3(0.4, 0.3, -0.8).normalize();
  expect(new Vector3().copy(spreadDirection(view, 0.03, () => 0.5)).angleTo(view)).toBeLessThan(
    1e-6,
  );
  for (const roll of [0, 1]) {
    const shot = new Vector3().copy(spreadDirection(view, 0.03, () => roll));
    expect(shot.length()).toBeCloseTo(1);
    expect(shot.angleTo(view)).toBeCloseTo(Math.hypot(0.03, 0.03), 3);
  }
});

it("turns the hips into a sidestep and walks backwards when retreating", () => {
  expect(strafe(0, 0, 0)).toEqual({ twist: 0, backward: false });
  const ahead = strafe(0, 0, -2);
  expect(ahead.twist).toBeCloseTo(0);
  expect(ahead.backward).toBe(false);
  const right = strafe(0, 2, 0);
  expect(right.twist).toBeCloseTo(-Math.PI / 2);
  expect(right.backward).toBe(false);
  const back = strafe(0, 0, 2);
  expect(Math.abs(back.twist)).toBeLessThan(1e-6);
  expect(back.backward).toBe(true);
});

describe.each(WEAPON_IDS)("holding the %s", (id) => {
  const rig = createPlayerRig();
  rig.group.rotation.y = 0.7;
  const animator = new LocomotionAnimator();
  applyPlayerPose(rig, animator.state);
  const at = new Vector3();
  const turn = new Quaternion();
  const direction = new Vector3(-Math.sin(0.7), 0.25, -Math.cos(0.7)).normalize();
  holdWeapon(rig.parts, id, { raise: 1, drawn: 1, recoil: 0, reload: 0, direction }, at, turn);
  rig.group.updateMatrixWorld(true);
  const palm = (forearm: { localToWorld(v: Vector3): Vector3 }) =>
    forearm.localToWorld(new Vector3(0, -0.302, 0));

  it("points the muzzle where the player aims", () => {
    const muzzle = new Vector3(0, 0, -1)
      .applyQuaternion(turn)
      .applyQuaternion(rig.parts.torso.getWorldQuaternion(new Quaternion()));
    expect(muzzle.angleTo(direction)).toBeLessThan(0.01);
  });
  it("keeps the right hand on the grip and the left within reach of the weapon", () => {
    const grip = rig.parts.torso.localToWorld(at.clone());
    expect(palm(rig.parts.leftForearm!).distanceTo(grip)).toBeLessThan(0.01);
    expect(palm(rig.parts.rightForearm!).distanceTo(grip)).toBeLessThan(0.3);
  });
  it("leaves no twist behind once the weapon is away", () => {
    applyPlayerPose(rig, animator.state);
    expect(rig.parts.leftArm.rotation.y).toBe(0);
    expect(rig.parts.rightArm.rotation.y).toBe(0);
    expect(rig.parts.hips.rotation.y).toBe(0);
  });
});
