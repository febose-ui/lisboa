import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { applyTransition, shouldBlend, transitionWeight, TRANSITION } from "./camera-transition";

describe("camera mode transitions", () => {
  it("eases in and out with no velocity step at either end", () => {
    expect(transitionWeight(0, 1)).toBe(0);
    expect(transitionWeight(1, 1)).toBe(1);
    expect(transitionWeight(0.5, 1)).toBeCloseTo(0.5);
    expect(transitionWeight(0.01, 1)).toBeLessThan(0.001);
    expect(1 - transitionWeight(0.99, 1)).toBeLessThan(0.001);
    expect(transitionWeight(3, 0)).toBe(1);
  });

  it("blends only between different modes that are close together", () => {
    expect(shouldBlend("foot", "car", 3)).toBe(true);
    expect(shouldBlend("car", "car", 3)).toBe(false);
    expect(shouldBlend("foot", "car", TRANSITION.maxMetres + 1)).toBe(false);
  });

  it("starts at the old pose and hands over to the live pose", () => {
    const state = {
      fromPosition: new Vector3(0, 2, 5),
      fromQuaternion: new Quaternion(),
      elapsed: 0,
      duration: 0.6,
      active: true,
    };
    const live = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
    const position = new Vector3(0, 4, 9);
    const quaternion = live.clone();
    expect(applyTransition(state, position, quaternion, 1 / 60)).toBe(true);
    expect(position.distanceTo(new Vector3(0, 2, 5))).toBeLessThan(0.01);
    let frames = 1;
    for (;;) {
      position.set(0, 4, 9);
      quaternion.copy(live);
      if (!applyTransition(state, position, quaternion, 1 / 60)) break;
      frames++;
    }
    expect(frames).toBe(Math.ceil(0.6 * 60) - 1);
    expect(position.y).toBe(4);
    expect(quaternion.angleTo(live)).toBe(0);
  });
});
