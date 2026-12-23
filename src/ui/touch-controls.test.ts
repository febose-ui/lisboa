import { describe, expect, it } from "vitest";
import { codeForCap, stickKeys, TouchKeyHolds } from "./touch-controls";

function recorder() {
  const events: string[] = [];
  const holds = new TouchKeyHolds({
    press: (code, repeat) => events.push(`${repeat ? "repeat" : "down"}:${code}`),
    release: (code) => events.push(`up:${code}`),
  });
  return { holds, events };
}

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

describe("touch key holds", () => {
  it("presses and releases only the keys that changed", () => {
    const { holds, events } = recorder();
    holds.set("stick", ["KeyW"]);
    holds.set("stick", ["KeyW", "ShiftLeft"]);
    holds.set("stick", ["KeyW"]);
    holds.set("stick", ["KeyW"]);
    holds.set("stick", []);
    expect(events).toEqual(["down:KeyW", "down:ShiftLeft", "up:ShiftLeft", "up:KeyW"]);
    expect(holds.size).toBe(0);
  });

  it("keeps a key down while another pointer or control still holds it", () => {
    const { holds, events } = recorder();
    holds.set("stick", ["KeyW"]);
    holds.set("move:KeyW:1", ["KeyW"]);
    holds.set("move:KeyW:2", ["KeyW"]);
    holds.release("move:KeyW:1");
    expect(events).toEqual(["down:KeyW"]);
    holds.release("stick");
    expect(events).toEqual(["down:KeyW"]);
    expect(holds.codes).toEqual(["KeyW"]);
    holds.release("move:KeyW:2");
    expect(events).toEqual(["down:KeyW", "up:KeyW"]);
    expect(holds.codes).toEqual([]);
  });

  it("releases the old direction before pressing the new one", () => {
    const { holds, events } = recorder();
    holds.set("stick", ["KeyW"]);
    holds.set("stick", ["KeyS"]);
    expect(events).toEqual(["down:KeyW", "up:KeyW", "down:KeyS"]);
  });

  it("reasserts active keys with repeat events without releasing them", () => {
    const { holds, events } = recorder();
    holds.set("stick", ["KeyW", "ShiftLeft"]);
    events.length = 0;
    holds.reassert();
    expect(events).toEqual(["repeat:KeyW", "repeat:ShiftLeft"]);
    expect(holds.codes).toEqual(["KeyW", "ShiftLeft"]);
    holds.clear();
    expect(events).toEqual(["repeat:KeyW", "repeat:ShiftLeft", "up:KeyW", "up:ShiftLeft"]);
    events.length = 0;
    holds.clear();
    expect(events).toEqual([]);
  });
});
