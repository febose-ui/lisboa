import { describe, expect, it } from "vitest";
import {
  LocomotionAnimator,
  animationSnapshotFromMotion,
  type AnimationSnapshot,
} from "./animation";
import type { PlayerMotion } from "./controller";

function snapshot(overrides: Partial<AnimationSnapshot> = {}): AnimationSnapshot {
  return {
    speed: 0,
    sprinting: false,
    grounded: true,
    verticalSpeed: 0,
    sliding: false,
    climbing: false,
    landed: false,
    ...overrides,
  };
}

function run(animator: LocomotionAnimator, motion: AnimationSnapshot, seconds: number): void {
  const frames = Math.round(seconds * 60);
  for (let frame = 0; frame < frames; frame++) animator.update(1 / 60, motion);
}

describe("LocomotionAnimator", () => {
  it("stays idle at rest", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot(), 1);
    expect(animator.state.clip).toBe("idle");
    expect(animator.state.blend).toBe(1);
    expect(animator.state.phase).toBeGreaterThanOrEqual(0);
    expect(animator.state.phase).toBeLessThan(1);
  });

  it("walks and runs from speed and sprint state", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot({ speed: 1.6 }), 0.4);
    expect(animator.state.clip).toBe("walk");
    run(animator, snapshot({ speed: 4.4, sprinting: true }), 0.4);
    expect(animator.state.clip).toBe("run");

    const walker = new LocomotionAnimator();
    run(walker, snapshot({ speed: 3.6 }), 0.4);
    expect(walker.state.clip).toBe("run");
    expect(walker.state.speedScale).toBeGreaterThanOrEqual(0.7);
  });

  it("distinguishes a jump from a fall", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot({ grounded: false, verticalSpeed: 4 }), 0.2);
    expect(animator.state.clip).toBe("jump");
    run(animator, snapshot({ grounded: false, verticalSpeed: -4 }), 0.2);
    expect(animator.state.clip).toBe("fall");
  });

  it("holds a landing pose briefly and then returns to idle", () => {
    const animator = new LocomotionAnimator({ landHold: 0.2 });
    run(animator, snapshot({ landed: true }), 0.05);
    expect(animator.state.clip).toBe("land");
    run(animator, snapshot(), 0.1);
    expect(animator.state.clip).toBe("land");
    run(animator, snapshot(), 0.4);
    expect(animator.state.clip).toBe("idle");
  });

  it("gives climb and slide priority over grounded states", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot({ speed: 4, climbing: true }), 0.2);
    expect(animator.state.clip).toBe("climb");
    run(animator, snapshot({ speed: 4, sliding: true, sprinting: true }), 0.2);
    expect(animator.state.clip).toBe("slide");
  });

  it("uses the action pose while a vehicle hit interrupts locomotion", () => {
    const animator = new LocomotionAnimator();
    run(
      animator,
      snapshot({ action: "knockdown", grounded: false, speed: 5, impactSide: -1 }),
      0.1,
    );
    expect(animator.state.clip).toBe("knockdown");
    expect(animator.state.impactSide).toBe(-1);
    run(animator, snapshot(), 0.4);
    expect(animator.state.clip).toBe("idle");
  });

  it("advances phase with locomotion speed", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot({ speed: 2.4 }), 0.25);
    const walkPhase = animator.state.phase;
    animator.reset();
    run(animator, snapshot({ speed: 6.2, sprinting: true }), 0.25);
    expect(animator.state.phase).not.toBeCloseTo(walkPhase, 3);
    expect(animator.state.phase).toBeGreaterThan(0);
  });

  it("ramps blend after a clip change", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot(), 0.2);
    animator.update(1 / 60, snapshot({ speed: 5, sprinting: true }));
    expect(animator.state.clip).toBe("run");
    expect(animator.state.blend).toBeLessThan(1);
    expect(animator.state.previous).toBe("idle");
    run(animator, snapshot({ speed: 5, sprinting: true }), 0.5);
    expect(animator.state.blend).toBe(1);
  });

  it("resets to a requested clip", () => {
    const animator = new LocomotionAnimator();
    run(animator, snapshot({ speed: 5, sprinting: true }), 0.5);
    animator.reset("idle");
    expect(animator.state.clip).toBe("idle");
    expect(animator.state.previous).toBe("idle");
    expect(animator.state.phase).toBe(0);
  });

  it("derives a snapshot from player motion", () => {
    const motion: PlayerMotion = {
      position: { x: 1, y: 2, z: 3 },
      heading: 0.5,
      velocity: { x: 0, y: -2, z: -4 },
      speed: 4,
      verticalSpeed: -2,
      grounded: false,
      mode: "on-foot",
      slope: 0.1,
      slopeNormal: { x: 0, y: 1, z: 0 },
      climbing: false,
      sliding: false,
      landedThisStep: true,
      landingSpeed: 4,
      jumpedThisStep: false,
      inputMagnitude: 1,
      sprinting: true,
      moveYaw: 0.5,
      action: null,
      actionTime: 0,
      impactSide: 1,
    };
    expect(animationSnapshotFromMotion(motion)).toEqual({
      speed: 4,
      sprinting: true,
      grounded: false,
      verticalSpeed: -2,
      sliding: false,
      climbing: false,
      landed: true,
      action: null,
      impactSide: 1,
    });
  });
});
