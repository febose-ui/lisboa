import { describe, expect, it } from "vitest";
import { codeForCap, stickKeys } from "./touch-controls";

describe("touch controls", () => {
  it("maps the stick to walking keys with a dead zone and diagonals", () => {
    expect(stickKeys(0.1, -0.1)).toEqual([]);
    expect(stickKeys(0, -0.6)).toEqual(["KeyW"]);
    expect(stickKeys(0.6, 0)).toEqual(["KeyD"]);
    expect(stickKeys(-0.5, 0.5)).toEqual(["KeyS", "KeyA"]);
    // A slightly crooked push still goes straight.
    expect(stickKeys(0.1, -0.7)).toEqual(["KeyW"]);
  });

  it("runs only when pushed fully forward", () => {
    expect(stickKeys(0, -1)).toEqual(["KeyW", "ShiftLeft"]);
    expect(stickKeys(0, 1)).toEqual(["KeyS"]);
  });

  it("turns hint caps into key codes", () => {
    expect(codeForCap("E")).toBe("KeyE");
    expect(codeForCap("Space")).toBe("Space");
    expect(codeForCap("Esc")).toBe("Escape");
    expect(codeForCap("WASD")).toBeUndefined();
    expect(codeForCap("Drag")).toBeUndefined();
  });
});
