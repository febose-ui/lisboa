import { describe, expect, it } from "vitest";
import { DEFAULT_INPUT_MAPPING, PlayerInputMapper, type GamepadSnapshot } from "./input";

function buttons(pressed: readonly number[] = []): GamepadSnapshot["buttons"] {
  return Array.from({ length: 16 }, (_value, index) => ({
    pressed: pressed.includes(index),
    value: pressed.includes(index) ? 1 : 0,
  }));
}

function pad(axes: readonly number[], pressed: readonly number[] = []): GamepadSnapshot {
  return { axes, buttons: buttons(pressed) };
}

const neutral = {
  forward: 0,
  right: 0,
  lookX: 0,
  lookY: 0,
  sprint: false,
  jump: false,
  interact: false,
};

describe("PlayerInputMapper", () => {
  it("treats explicitly undefined settings as defaults", () => {
    // PlayerInputSource forwards its optional settings this way. Spreading them
    // over the defaults once turned every mouse look into NaN.
    const mapper = new PlayerInputMapper({
      sensitivity: undefined,
      gamepadLookRate: undefined,
      deadzone: undefined,
      invertLookY: undefined,
    } as unknown as ConstructorParameters<typeof PlayerInputMapper>[0]);
    expect(mapper.mapping).toEqual(DEFAULT_INPUT_MAPPING);
  });

  it("maps WASD to forward and right axes", () => {
    const input = new PlayerInputMapper();
    input.keyDown("KeyW");
    input.keyDown("KeyD");
    expect(input.read(1 / 60)).toMatchObject({ forward: 1, right: 1 });
    input.keyUp("KeyW");
    expect(input.read(1 / 60)).toMatchObject({ forward: 0, right: 1 });
  });

  it("cancels opposite keys and supports the arrow keys", () => {
    const input = new PlayerInputMapper();
    input.keyDown("KeyW");
    input.keyDown("ArrowDown");
    input.keyDown("ArrowLeft");
    expect(input.read(1 / 60)).toMatchObject({ forward: 0, right: -1 });
  });

  it("maps sprint, jump and interact", () => {
    const input = new PlayerInputMapper();
    input.keyDown("ShiftLeft");
    input.keyDown("Space");
    input.keyDown("KeyE");
    expect(input.read(1 / 60)).toMatchObject({ sprint: true, jump: true, interact: true });
  });

  it("consumes mouse look exactly once", () => {
    const input = new PlayerInputMapper();
    input.addLook(0.2, -0.1);
    const first = input.read(1 / 60);
    expect(first.lookX).toBeCloseTo(0.2, 8);
    expect(first.lookY).toBeCloseTo(-0.1, 8);
    const second = input.read(1 / 60);
    expect(second.lookX).toBe(0);
    expect(second.lookY).toBe(0);
  });

  it("can invert vertical look", () => {
    const input = new PlayerInputMapper({ invertLookY: true });
    input.addLook(0, 0.2);
    expect(input.read(1 / 60).lookY).toBeCloseTo(-0.2, 8);
  });

  it("drops held keys and look when paused", () => {
    const input = new PlayerInputMapper();
    input.keyDown("KeyW");
    input.addLook(0.4, 0.4);
    input.setPaused(true);
    input.keyDown("KeyD");
    expect(input.read(1 / 60)).toEqual(neutral);
    input.setPaused(false);
    expect(input.read(1 / 60)).toEqual(neutral);
    input.keyDown("KeyD");
    expect(input.read(1 / 60).right).toBe(1);
  });

  it("clears held input on blur without pausing", () => {
    const input = new PlayerInputMapper();
    input.keyDown("KeyW");
    input.clearHeld();
    expect(input.read(1 / 60).forward).toBe(0);
    expect(input.isPaused).toBe(false);
  });

  it("applies a radial gamepad deadzone and inverts the forward stick", () => {
    const input = new PlayerInputMapper({ deadzone: 0.2 });
    input.setGamepad(pad([0.1, -0.05]));
    expect(input.read(1 / 60)).toMatchObject({ forward: 0, right: 0 });

    input.setGamepad(pad([0, -1]));
    const forward = input.read(1 / 60);
    expect(forward.forward).toBeCloseTo(1, 5);
    expect(forward.right).toBe(0);

    input.setGamepad(pad([1, 0]));
    expect(input.read(1 / 60).right).toBeCloseTo(1, 5);
  });

  it("scales gamepad look by frame time and consumes it", () => {
    const input = new PlayerInputMapper({ gamepadLookRate: 2, deadzone: 0.1 });
    input.setGamepad(pad([0, 0, 1, -0.5]));
    const first = input.read(0.5);
    expect(first.lookX).toBeGreaterThan(0.8);
    expect(first.lookX).toBeLessThan(1);
    expect(first.lookY).toBeLessThan(0);
    input.setGamepad(pad([0, 0, 0, 0]));
    expect(input.read(0.5)).toMatchObject({ lookX: 0, lookY: 0 });
  });

  it("maps gamepad buttons", () => {
    const input = new PlayerInputMapper();
    input.setGamepad(pad([0, 0], [0, 2, 5]));
    expect(input.read(1 / 60)).toMatchObject({ jump: true, interact: true, sprint: true });
  });

  it("maps the d-pad as digital movement", () => {
    const input = new PlayerInputMapper();
    input.setGamepad(pad([0, 0], [12, 15]));
    const read = input.read(1 / 60);
    expect(read.forward).toBe(1);
    expect(read.right).toBe(1);
  });

  it("reports a single pause edge per button press", () => {
    const input = new PlayerInputMapper();
    input.setGamepad(pad([0, 0], [9]));
    expect(input.takePauseEdge()).toBe(true);
    expect(input.takePauseEdge()).toBe(false);
    input.setGamepad(pad([0, 0], [9]));
    expect(input.takePauseEdge()).toBe(false);
    input.setGamepad(pad([0, 0], []));
    input.setGamepad(pad([0, 0], [9]));
    expect(input.takePauseEdge()).toBe(true);
  });

  it("returns neutral input for invalid frame times", () => {
    const input = new PlayerInputMapper();
    input.keyDown("KeyW");
    expect(input.read(Number.NaN).forward).toBe(1);
    input.setGamepad(pad([0, 0, 1, 0]));
    expect(input.read(Number.POSITIVE_INFINITY).lookX).toBe(0);
  });
});
